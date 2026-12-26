"""Lightweight pure-Python semantic vector embeddings for Twiggy's compact catalogue.

Why this design (instead of torch/sentence-transformers or pgvector)?
- Twiggy's catalogue has 120 restaurants, 3,000 dishes, 230 unique dish names, and 46 base dishes.
- Production runs on Render free tier (512 MB RAM) with PostgreSQL, and local dev/tests use SQLite.
- Sublinear TF-IDF vectors over enriched culinary profiles (ingredients, flavor, texture, meal time,
  English + Hinglish synonyms, word unigrams/bigrams, and char 3-4 grams) use zero extra native
  dependencies, <1 MB RAM, <1 ms query latency, and persist portably as JSON in `semantic_embeddings`.
"""
from __future__ import annotations

from collections import Counter
import hashlib
import math
import re
from typing import Any
import weakref

from sqlalchemy import delete, select
from sqlalchemy.orm import Session

from app.models import Dish, Restaurant, SemanticEmbedding

_VARIANT_SUFFIX_RE = re.compile(r"\s*\((Combo|Large|Regular|Special)\)\s*$", re.IGNORECASE)
_TOKEN_RE = re.compile(r"[a-z0-9]+")

# Minimum cosine similarity required before accepting a semantic fallback match.
SEMANTIC_MIN_SCORE = 0.24

# Query stop words stripped when computing semantic vectors so fillers don't dilute craving signals.
_EMBED_STOP_WORDS = frozenset({
    "a", "an", "the", "is", "are", "was", "were", "be", "to", "of", "in", "on", "at", "for",
    "with", "and", "or", "by", "from", "as", "into", "about", "like", "me", "my", "i", "we",
    "you", "your", "want", "need", "show", "give", "find", "get", "order", "suggest", "recommend",
    "please", "something", "anything", "some", "any", "very", "really", "super", "good", "nice",
    "best", "tasty", "yummy", "delicious", "food", "dish", "dishes", "meal", "eat", "have",
    "craving", "feel", "feeling", "mood", "can", "could", "would", "after", "before", "under",
    "below", "above", "over", "near", "nearby", "around", "right", "now", "today", "tonight",
    "chahiye", "bhejo", "dikhao", "karo", "kuch", "aur", "liye", "khana", "khaana", "hai",
})

# Foods completely absent from Twiggy's seeded catalogue — never semantically substitute them.
_ABSENT_FOOD_NOUNS = frozenset({
    "burger", "burgers", "pizza", "pizzas", "sushi", "sashimi", "taco", "tacos", "burrito",
    "burritos", "quesadilla", "ramen", "udon", "pho", "pasta", "spaghetti", "penne", "lasagna",
    "macaroni", "sandwich", "sandwiches", "subway", "hotdog", "steak", "waffle", "waffles",
    "pancake", "pancakes", "donut", "donuts", "doughnut", "croissant", "bagel", "momo", "momos",
    "dumpling", "dumplings", "falafel", "hummus", "shawarma", "pita", "kebab", "kebabs",
    "nachos", "popcorn", "tiramisu", "cheesecake", "gelato", "espresso", "cappuccino", "latte",
    "mojito", "boba", "kimchi", "bibimbap", "padthai", "risotto", "gnocchi", "fries",
})

# Explicit protein / dietary terms: if user names one, semantic fallback must not swap it out.
_EXPLICIT_PROTEIN_TERMS: dict[str, tuple[str, ...]] = {
    "chicken": ("chicken", "murgh"),
    "mutton": ("mutton", "lamb", "gosht"),
    "lamb": ("mutton", "lamb", "gosht"),
    "beef": ("beef",),
    "pork": ("pork", "bacon", "ham"),
    "fish": ("fish",),
    "prawn": ("prawn", "prawns", "shrimp"),
    "prawns": ("prawn", "prawns", "shrimp"),
    "shrimp": ("prawn", "prawns", "shrimp"),
    "crab": ("crab",),
    "lobster": ("lobster",),
    "egg": ("egg", "eggs", "anda"),
    "eggs": ("egg", "eggs", "anda"),
    "anda": ("egg", "eggs", "anda"),
}

# Rich culinary semantic profiles for all 46 base dishes in twiggy_genie_v1.
BASE_DISH_PROFILES: dict[str, str] = {
    "aloo paratha": "north indian flatbread stuffed potato spiced wheat breakfast brunch lunch dinner hearty filling comfort butter ghee punjabi dhaba nashta paratha warm crispy",
    "bhel puri": "street food chaat mumbai puffed rice tangy sweet spicy light crunchy crispy evening snack chutneys refreshing chatpata nashta",
    "butter chicken": "north indian creamy rich tomato makhani gravy chicken nonveg curry dinner lunch hearty comfort classic punjabi mild slightly sweet silky restaurant favorite",
    "chettinad chicken": "south indian spicy aromatic pepper chicken nonveg curry tamil nadu fiery bold teekha masala gravy dinner lunch hearty",
    "chicken kathi roll": "street food wrap roll flatbread chicken nonveg savory portable quick snack lunch dinner kolkata tangy smoky grilled filling",
    "chilli paneer": "indo chinese spicy tangy cottage cheese paneer veg starter wok tossed pepper sauce garlic onion crispy glossy snack dinner evening appetizer",
    "chocolate brownie": "dessert sweet rich dark chocolate baked cake fudge bakery indulgent treat after dinner craving cocoa soft",
    "chole bhature": "north indian punjabi chickpea curry fried fluffy bread hearty heavy indulgent brunch lunch breakfast filling spicy tangy comfort street",
    "crab masala": "seafood coastal spicy crab nonveg shell curry masala gravy rich fiery tangy dinner lunch south indian",
    "dabeli": "street food gujarati kutch sweet spicy tangy potato bun slider peanut pomegranate snack evening chaat quick chatpata",
    "dal makhani": "north indian creamy slow cooked black lentils butter cream rich comforting mild hearty dinner lunch classic punjabi vegetarian protein gravy",
    "egg biryani": "biryani spiced fragrant rice egg anda eggetarian dum festive hearty filling dinner lunch aromatic masala pot",
    "egg fried rice": "indo chinese wok tossed rice egg anda eggetarian savory quick comfort light smoky pepper soy lunch dinner",
    "fish fry": "seafood coastal crispy pan fried fish nonveg spicy tangy crunchy starter appetizer side dinner lunch golden masala",
    "fruit custard": "dessert sweet chilled cold creamy milk fresh seasonal fruits light refreshing summer after dinner treat",
    "grilled chicken bowl": "healthy high protein fitness gym diet lean grilled chicken nonveg bowl clean balanced macro lunch dinner light savory wholesome",
    "gulab jamun": "dessert sweet indian mithai syrupy warm soft milk dumplings cardamom festive traditional after dinner sugar treat",
    "hyderabadi chicken biryani": "biryani royal festive aromatic dum fragrant basmati rice chicken nonveg spicy masala saffron hearty dinner lunch filling hyderabad classic",
    "idli sambar": "south indian steamed rice cake lentil broth sambar breakfast nashta tiffin light healthy mild soft comforting vegan morning easy digest",
    "jeera rice": "north indian mild aromatic cumin basmati steamed rice side bowl simple light comforting plain lunch dinner pairing",
    "kadai paneer": "north indian spicy bell pepper capsicum tomato gravy cottage cheese paneer veg wok masala hearty dinner lunch rich aromatic",
    "kung pao chicken": "indo chinese spicy nutty peanut pepper wok chicken nonveg stir fry glossy savory tangy bold lunch dinner",
    "lemon rice": "south indian tangy citrus zesty yellow rice peanut curry leaf light quick breakfast lunch tiffin travel friendly comforting",
    "masala dosa": "south indian crispy crepe pancake potato filling sambar chutney breakfast nashta tiffin classic udupi crunchy savory brunch dinner",
    "medu vada": "south indian crispy fried savory lentil donut ring crunchy fluffy sambar breakfast nashta tiffin evening snack morning",
    "millet khichdi": "healthy light comfort food grain millet lentil porridge warm soothing easy digest diet fitness lunch dinner sick day wholesome",
    "mutton biryani": "biryani royal rich festive aromatic dum fragrant rice mutton lamb gosht nonveg spicy slow cooked hearty indulgent dinner lunch",
    "mysore masala dosa": "south indian crispy spicy red garlic chutney crepe potato masala breakfast nashta tiffin fiery crunchy classic",
    "paneer biryani": "biryani fragrant aromatic dum spiced basmati rice cottage cheese paneer veg festive hearty dinner lunch filling masala pot",
    "paneer butter masala": "north indian creamy rich tomato makhani butter gravy cottage cheese paneer veg mild velvety classic curry comfort dinner lunch",
    "paneer tikka salad": "healthy high protein fitness gym diet fresh greens smoky cottage cheese paneer veg crisp light bowl clean lunch dinner low carb",
    "pani puri": "street food chaat golgappe puchka crispy hollow puri tangy spicy mint water mumbai evening snack light refreshing chatpata",
    "pav bhaji": "street food mumbai buttery mashed vegetable curry toasted bread pav tangy spicy evening snack comfort hearty dinner chatpata",
    "peanut chikki": "dessert sweet crunchy brittle jaggery peanut moongfali traditional indian mithai energy bar snack bite sweet tooth",
    "prawn curry": "seafood coastal coconut tangy spicy prawn shrimp nonveg gravy masala curry rich aromatic dinner lunch goan kerala south",
    "quinoa salad": "healthy high protein vegan plant based diet fitness gym fresh crisp greens superfood grain light bowl clean detox lunch dinner low calorie",
    "rasmalai": "dessert sweet chilled cold creamy saffron cardamom milk paneer mithai soft delicate festive royal indian after dinner treat",
    "rava upma": "south indian light warm semolina sooji savory breakfast nashta tiffin mild soft quick morning comfort simple",
    "rogan josh": "north indian kashmiri aromatic rich slow cooked mutton lamb nonveg gravy red spices warm bold festive hearty dinner lunch",
    "schezwan fried rice": "indo chinese spicy fiery red chili garlic wok fried rice veg teekha smoky bold tangy quick lunch dinner",
    "sprouts chaat": "healthy light vegan protein fitness snack tangy fresh sprouts salad crunchy refreshing evening diet low calorie chatpata",
    "vada pav": "street food mumbai spicy potato fritter bun slider garlic chutney quick grab go evening snack crispy filling affordable chatpata",
    "veg dum biryani": "biryani fragrant aromatic slow cooked dum spiced basmati rice vegetables veg festive hearty dinner lunch masala pot",
    "veg hakka noodles": "indo chinese wok tossed stir fry noodles chowmein veg savory crunchy veggies garlic soy quick lunch dinner street",
    "veg manchurian": "indo chinese tangy savory crispy vegetable balls dark garlic soy gravy sauce starter snack lunch dinner appetizer wok",
    "veg thali (coastal)": "south indian coastal complete platter assorted meal balanced curry rice bread hearty filling wholesome lunch dinner combo variety",
}

CUISINE_PROFILES: dict[str, str] = {
    "biryani": "biryani dum fragrant aromatic basmati rice festive royal hearty masala pot",
    "chinese": "indo chinese wok stir fry noodles chowmein fried rice spicy garlic soy tangy",
    "desserts": "dessert sweet mithai cake treat sugary indulgent after dinner bakery",
    "healthy": "healthy fitness gym diet high protein light clean bowl salad low calorie wholesome",
    "north indian": "north indian punjabi rich creamy gravy curry flatbread roti paratha comfort classic",
    "seafood": "seafood coastal fish prawn crab ocean tangy spicy curry fry",
    "south indian": "south indian udupi tiffin breakfast dosa idli sambar chutney light crisp fermented",
    "street food": "street food chaat snack evening chatpata tangy spicy quick crispy mumbai",
}

# Synonym expansion pairs: query words expand softly toward canonical culinary terms.
_QUERY_SYNONYMS: dict[str, tuple[str, ...]] = {
    "mithai": ("dessert", "sweet", "indian"),
    "sweet": ("dessert", "mithai"),
    "sweets": ("dessert", "mithai"),
    "desserts": ("dessert", "sweet"),
    "sugar": ("dessert", "sweet"),
    "cake": ("brownie", "chocolate", "dessert"),
    "cocoa": ("chocolate", "brownie", "dessert"),
    "chilled": ("cold", "dessert"),
    "cold": ("chilled", "dessert"),
    "gym": ("healthy", "protein", "fitness"),
    "fitness": ("healthy", "protein", "gym"),
    "workout": ("healthy", "protein", "fitness"),
    "diet": ("healthy", "light", "salad"),
    "lowcal": ("healthy", "light", "salad"),
    "clean": ("healthy", "light", "bowl"),
    "wholesome": ("healthy", "balanced"),
    "nashta": ("breakfast", "tiffin", "morning"),
    "morning": ("breakfast", "tiffin", "nashta"),
    "tiffin": ("breakfast", "south", "indian"),
    "brunch": ("breakfast", "hearty"),
    "chaat": ("street", "snack", "tangy", "chatpata"),
    "chatpata": ("chaat", "tangy", "spicy", "snack"),
    "snack": ("street", "evening", "light"),
    "snacks": ("street", "evening", "snack"),
    "evening": ("snack", "street", "chaat"),
    "teekha": ("spicy", "fiery"),
    "fiery": ("spicy", "teekha"),
    "mirchi": ("spicy", "chili"),
    "halka": ("light", "mild"),
    "comfort": ("comforting", "warm", "hearty"),
    "comforting": ("comfort", "warm", "hearty"),
    "soothing": ("comfort", "light", "warm"),
    "sick": ("light", "khichdi", "porridge", "soothing"),
    "cottage": ("paneer",),
    "chowmein": ("noodles", "hakka", "chinese"),
    "noodle": ("noodles", "hakka", "chinese"),
    "stirfry": ("wok", "chinese"),
    "wok": ("chinese", "stir", "fry"),
    "coastal": ("seafood", "fish", "prawn"),
    "ocean": ("seafood", "fish"),
    "golgappe": ("pani", "puri", "chaat"),
    "puchka": ("pani", "puri", "chaat"),
    "moongfali": ("peanut",),
    "kaju": ("cashew",),
    "anda": ("egg",),
    "gosht": ("mutton", "lamb"),
    "flatbread": ("paratha", "roti"),
    "crepe": ("dosa", "crispy"),
    "pancake": ("dosa",),
    "porridge": ("khichdi", "warm"),
    "platter": ("thali", "combo"),
    "crunchy": ("crispy", "crisp"),
    "crisp": ("crispy", "crunchy"),
    "velvety": ("creamy", "rich"),
    "silky": ("creamy", "rich"),
    "festive": ("royal", "biryani", "mithai"),
    "protein": ("healthy", "fitness", "gym"),
    "gravy": ("curry", "masala"),
    "curry": ("gravy", "masala"),
    "lentil": ("dal", "makhani", "lentils"),
    "lentils": ("dal", "makhani", "lentil"),
    "dal": ("lentil", "lentils"),
}

# Curated symptom/wellness intent -> ranked base dishes in Twiggy's catalogue.
# Applied cleanly inside semantic_search_scores without diluting TF-IDF food vectors.
_WELLNESS_INTENT_RULES: tuple[tuple[frozenset[str], tuple[str, ...]], ...] = (
    (
        frozenset({"bloated", "bloating", "bloat", "gas", "gassy"}),
        ("millet khichdi", "jeera rice", "idli sambar", "rava upma"),
    ),
    (
        frozenset({"acidity", "acid", "reflux", "heartburn", "gastritis", "nausea", "nauseous", "vomit", "vomiting", "indigestion"}),
        ("millet khichdi", "idli sambar", "jeera rice", "rava upma"),
    ),
    (
        frozenset({"diarrhea", "diarrhoea", "motions"}),
        ("jeera rice", "millet khichdi", "idli sambar"),
    ),
    (
        frozenset({"constipation", "constipated", "fiber", "fibre"}),
        ("quinoa salad", "sprouts chaat", "millet khichdi"),
    ),
    (
        frozenset({"gut", "microbiome", "probiotic", "probiotics", "prebiotic", "prebiotics", "fermented", "digestion", "digestive"}),
        ("idli sambar", "millet khichdi", "quinoa salad", "sprouts chaat"),
    ),
    (
        frozenset({"stomach", "tummy", "belly", "upset", "digest"}),
        ("millet khichdi", "idli sambar", "jeera rice", "rava upma"),
    ),
    (
        frozenset({"dizzy", "dizziness", "lightheaded", "faint", "fainting", "weak", "weakness", "dehydrated", "dehydration", "electrolyte", "electrolytes", "chakkar", "kamzori"}),
        ("lemon rice", "idli sambar", "rava upma", "millet khichdi", "fruit custard"),
    ),
    (
        frozenset({"headache", "migraine", "hangover", "tired", "fatigue", "fatigued", "energy", "thakan"}),
        ("lemon rice", "millet khichdi", "idli sambar", "quinoa salad"),
    ),
    (
        frozenset({"fever", "flu", "cough", "throat", "bukhar", "sardi", "khasi", "unwell", "ill"}),
        ("millet khichdi", "idli sambar", "rava upma", "jeera rice"),
    ),
    (
        frozenset({"recovery", "detox"}),
        ("millet khichdi", "quinoa salad", "idli sambar", "grilled chicken bowl", "paneer tikka salad"),
    ),
    (
        frozenset({"eye", "eyes", "eyesight", "vision", "sight", "retina", "aankh", "aankhon", "aankhein", "nazar"}),
        ("quinoa salad", "sprouts chaat", "paneer tikka salad", "millet khichdi", "fish fry", "egg biryani", "egg fried rice", "fruit custard"),
    ),
    (
        frozenset({"skin", "glow", "acne", "pimple", "pimples", "twacha"}),
        ("quinoa salad", "sprouts chaat", "fruit custard", "millet khichdi", "grilled chicken bowl", "fish fry"),
    ),
    (
        frozenset({"hair", "hairfall", "dandruff", "scalp", "nail", "nails", "baal"}),
        ("sprouts chaat", "quinoa salad", "egg biryani", "grilled chicken bowl", "paneer tikka salad", "fish fry", "millet khichdi"),
    ),
    (
        frozenset({"bone", "bones", "joint", "joints", "knee", "knees", "calcium", "haddi", "haddiyon", "jodon"}),
        ("paneer tikka salad", "quinoa salad", "sprouts chaat", "millet khichdi", "fish fry", "dal makhani"),
    ),
    (
        frozenset({"heart", "cardiac", "cholesterol", "bp", "dil"}),
        ("quinoa salad", "sprouts chaat", "millet khichdi", "idli sambar", "grilled chicken bowl"),
    ),
    (
        frozenset({"brain", "memory", "focus", "concentration", "dimag", "dimaag"}),
        ("quinoa salad", "sprouts chaat", "fish fry", "egg fried rice", "egg biryani", "grilled chicken bowl", "millet khichdi"),
    ),
    (
        frozenset({"sleep", "insomnia", "stress", "anxiety", "neend"}),
        ("millet khichdi", "idli sambar", "jeera rice", "rava upma", "fruit custard"),
    ),
    (
        frozenset({"immunity", "immune"}),
        ("sprouts chaat", "quinoa salad", "millet khichdi", "idli sambar", "lemon rice", "grilled chicken bowl"),
    ),
    (
        frozenset({"iron", "anemia", "anaemia", "hemoglobin", "khoon"}),
        ("sprouts chaat", "quinoa salad", "millet khichdi", "dal makhani", "grilled chicken bowl", "egg biryani"),
    ),
    (
        frozenset({"diabetes", "diabetic"}),
        ("quinoa salad", "sprouts chaat", "millet khichdi", "paneer tikka salad", "grilled chicken bowl"),
    ),
    (
        frozenset({"liver", "kidney", "kidneys"}),
        ("millet khichdi", "idli sambar", "quinoa salad", "jeera rice"),
    ),
    (
        frozenset({"teeth", "tooth", "gum", "gums", "oral", "ulcer", "ulcers"}),
        ("millet khichdi", "idli sambar", "rava upma", "paneer tikka salad", "fruit custard"),
    ),
    (
        frozenset({"period", "periods", "cramp", "cramps", "pms"}),
        ("millet khichdi", "idli sambar", "sprouts chaat", "quinoa salad", "fruit custard"),
    ),
    (
        frozenset({"muscle", "muscles"}),
        ("grilled chicken bowl", "paneer tikka salad", "sprouts chaat", "egg biryani", "quinoa salad"),
    ),
)

_WELLNESS_PHRASE_RULES: tuple[tuple[re.Pattern[str], tuple[str, ...]], ...] = (
    (
        re.compile(r"\b(pet\s+dard|pet\s+kharab|pet\s+heavy|pet\s+saaf|pet\s+ke\s+liye)\b", re.IGNORECASE),
        ("millet khichdi", "jeera rice", "idli sambar", "rava upma"),
    ),
    (
        re.compile(r"\bloose\s+motion\w*\b", re.IGNORECASE),
        ("jeera rice", "millet khichdi", "idli sambar"),
    ),
    (
        re.compile(r"\b(have|having|got|caught)\s+(a\s+)?cold\b|\bcold\s+relief\b", re.IGNORECASE),
        ("millet khichdi", "idli sambar", "rava upma", "jeera rice"),
    ),
    (
        re.compile(r"\b(dry\s+eyes?|eye\s+strain|weak\s+eyesight|blurred\s+vision)\b", re.IGNORECASE),
        ("quinoa salad", "sprouts chaat", "paneer tikka salad", "millet khichdi", "fish fry", "egg biryani", "egg fried rice", "fruit custard"),
    ),
    (
        re.compile(r"\bblood\s+pressure\b", re.IGNORECASE),
        ("quinoa salad", "sprouts chaat", "millet khichdi", "idli sambar", "grilled chicken bowl"),
    ),
    (
        re.compile(r"\bblood\s+sugar\b|\bsugar\s+(level|control|patient)\b", re.IGNORECASE),
        ("quinoa salad", "sprouts chaat", "millet khichdi", "paneer tikka salad", "grilled chicken bowl"),
    ),
)

WELLNESS_INTENT_KEYWORDS: frozenset[str] = frozenset().union(*(kws for kws, _ in _WELLNESS_INTENT_RULES))


def _match_wellness_dish_scores(
    q_clean: str,
    tokens: list[str],
    required_proteins: list[tuple[str, ...]],
) -> dict[str, float]:
    token_set = set(tokens)
    scores: dict[str, float] = {}

    def _apply(dishes: tuple[str, ...]) -> None:
        for rank, base_name in enumerate(dishes):
            if not dish_matches_required_proteins(base_name, required_proteins):
                continue
            score = round(max(0.45, 0.85 - rank * 0.08), 4)
            if score > scores.get(base_name, 0.0):
                scores[base_name] = score

    for pattern, dishes in _WELLNESS_PHRASE_RULES:
        if pattern.search(q_clean):
            _apply(dishes)
    for keywords, dishes in _WELLNESS_INTENT_RULES:
        if token_set & keywords:
            _apply(dishes)
    return scores


def normalize_base_dish_name(name: str) -> str:
    return _VARIANT_SUFFIX_RE.sub("", (name or "").strip()).strip().lower()


def _text_hash(text: str) -> str:
    return hashlib.sha256(text.encode("utf-8")).hexdigest()


def _extract_features(text: str, *, expand_synonyms: bool = False) -> list[str]:
    raw_tokens = _TOKEN_RE.findall((text or "").lower())
    words = [t for t in raw_tokens if len(t) >= 2 and t not in _EMBED_STOP_WORDS and not t.isdigit()]
    if expand_synonyms:
        expanded = list(words)
        for w in words:
            syns = _QUERY_SYNONYMS.get(w)
            if syns:
                expanded.extend(syns)
        words = expanded

    features: list[str] = []
    for w in words:
        features.append(f"w:{w}")
        if len(w) >= 4:
            # Lightweight char 4-grams bridge inflections ("comforting" <-> "comfort", "desserts" <-> "dessert").
            for i in range(0, len(w) - 3):
                features.append(f"c:{w[i:i+4]}")
    for i in range(len(words) - 1):
        if words[i] != words[i + 1]:
            features.append(f"b:{words[i]}_{words[i+1]}")
    return features


def _build_dish_source_text(base_name: str, sample_dishes: list[Dish], cuisines: set[str]) -> str:
    parts = [base_name]
    profile = BASE_DISH_PROFILES.get(base_name, "")
    if profile:
        parts.append(profile)
    for c in sorted(cuisines):
        parts.append(c)
        c_prof = CUISINE_PROFILES.get(c.lower(), "")
        if c_prof:
            parts.append(c_prof)
    if sample_dishes:
        veg_types = {d.veg_type for d in sample_dishes}
        if "veg" in veg_types:
            parts.append("vegetarian veg")
        if "egg" in veg_types:
            parts.append("egg eggetarian")
        if "nonveg" in veg_types:
            parts.append("nonveg meat")
        if any(d.jain_friendly for d in sample_dishes):
            parts.append("jain friendly mild no onion garlic")
        avg_spice = sum(d.spice_level for d in sample_dishes) / len(sample_dishes)
        if avg_spice >= 3.0:
            parts.append("spicy hot teekha fiery")
        elif avg_spice <= 1.0:
            parts.append("mild light gentle halka")
        else:
            parts.append("medium spiced flavorful")
        allergens = sorted({a.lower() for d in sample_dishes for a in (d.allergens or [])})
        if allergens:
            parts.append(" ".join(allergens))
    return " ".join(parts)


def _build_restaurant_source_text(rest: Restaurant, rest_dishes: list[Dish]) -> str:
    c_prof = CUISINE_PROFILES.get((rest.cuisine or "").lower(), "")
    base_names = sorted({normalize_base_dish_name(d.name) for d in rest_dishes})
    return " ".join(
        p for p in (rest.name, rest.city, rest.cuisine, c_prof, rest.description_sanitized, " ".join(base_names)) if p
    )


def _compute_tfidf_vectors(docs: dict[str, str]) -> tuple[dict[str, dict[str, float]], dict[str, float]]:
    n_docs = len(docs)
    if n_docs == 0:
        return {}, {}

    doc_tf: dict[str, Counter[str]] = {}
    df: Counter[str] = Counter()
    for key, text in docs.items():
        counts = Counter(_extract_features(text, expand_synonyms=False))
        doc_tf[key] = counts
        for feat in counts:
            df[feat] += 1

    idf: dict[str, float] = {
        feat: round(math.log((1.0 + n_docs) / (1.0 + count)) + 1.0, 6)
        for feat, count in df.items()
    }

    vectors: dict[str, dict[str, float]] = {}
    for key, counts in doc_tf.items():
        raw_vec: dict[str, float] = {}
        for feat, tf in counts.items():
            # Word & bigram features carry higher weight than char n-grams for precision.
            kind_weight = 1.0 if feat.startswith("w:") else (1.1 if feat.startswith("b:") else 0.4)
            raw_vec[feat] = (1.0 + math.log(tf)) * idf[feat] * kind_weight
        norm = math.sqrt(sum(v * v for v in raw_vec.values()))
        if norm > 0:
            # Keep compact rounded weights (prune near-zero noise)
            vectors[key] = {k: round(v / norm, 5) for k, v in raw_vec.items() if (v / norm) >= 0.01}
        else:
            vectors[key] = {}
    return vectors, idf


def cosine_similarity_sparse(a: dict[str, float], b: dict[str, float]) -> float:
    if not a or not b:
        return 0.0
    if len(a) > len(b):
        a, b = b, a
    return sum(val * b.get(key, 0.0) for key, val in a.items())


def vectorize_query(query: str, idf: dict[str, float]) -> dict[str, float]:
    counts = Counter(_extract_features(query, expand_synonyms=True))
    raw_vec: dict[str, float] = {}
    for feat, tf in counts.items():
        w_idf = idf.get(feat)
        if w_idf is None:
            continue
        kind_weight = 1.0 if feat.startswith("w:") else (1.1 if feat.startswith("b:") else 0.4)
        raw_vec[feat] = (1.0 + math.log(tf)) * w_idf * kind_weight
    norm = math.sqrt(sum(v * v for v in raw_vec.values()))
    if norm <= 0:
        return {}
    return {k: v / norm for k, v in raw_vec.items()}


class _EmbeddingIndex:
    __slots__ = ("dish_vectors", "rest_vectors", "idf")

    def __init__(
        self,
        dish_vectors: dict[str, dict[str, float]],
        rest_vectors: dict[str, dict[str, float]],
        idf: dict[str, float],
    ) -> None:
        self.dish_vectors = dish_vectors
        self.rest_vectors = rest_vectors
        self.idf = idf


_INDEX_CACHE: weakref.WeakKeyDictionary[Any, tuple[int, _EmbeddingIndex]] = weakref.WeakKeyDictionary()


def sync_semantic_embeddings(db: Session) -> dict[str, int]:
    """Compute and upsert lightweight TF-IDF embeddings for all base dishes and restaurants."""
    restaurants = db.execute(select(Restaurant)).scalars().all()
    dishes = db.execute(select(Dish)).scalars().all()
    if not restaurants and not dishes:
        return {"base_dishes": 0, "restaurants": 0, "total": 0}

    rest_by_id = {r.id: r for r in restaurants}
    dishes_by_rest: dict[str, list[Dish]] = {}
    dishes_by_base: dict[str, list[Dish]] = {}
    cuisines_by_base: dict[str, set[str]] = {}
    for d in dishes:
        dishes_by_rest.setdefault(d.restaurant_id, []).append(d)
        base = normalize_base_dish_name(d.name)
        dishes_by_base.setdefault(base, []).append(d)
        rest = rest_by_id.get(d.restaurant_id)
        if rest:
            cuisines_by_base.setdefault(base, set()).add(rest.cuisine)

    docs: dict[str, str] = {}
    meta: dict[str, tuple[str, str]] = {}
    for base, d_list in sorted(dishes_by_base.items()):
        key = f"base_dish:{base}"
        docs[key] = _build_dish_source_text(base, d_list, cuisines_by_base.get(base, set()))
        meta[key] = ("base_dish", base)
    for r in restaurants:
        c_prof = CUISINE_PROFILES.get((r.cuisine or "").lower(), "")
        key = f"restaurant:{r.id}"
        docs[key] = _build_restaurant_source_text(r, dishes_by_rest.get(r.id, []))
        meta[key] = ("restaurant", r.id)

    vectors, _ = _compute_tfidf_vectors(docs)

    existing = {
        row.entity_key: row for row in db.execute(select(SemanticEmbedding)).scalars().all()
    }
    stale_keys = set(existing.keys()) - set(docs.keys())
    if stale_keys:
        db.execute(delete(SemanticEmbedding).where(SemanticEmbedding.entity_key.in_(stale_keys)))

    to_add: list[SemanticEmbedding] = []
    for key, src_text in docs.items():
        etype, eid = meta[key]
        h = _text_hash(src_text)
        vec = vectors.get(key, {})
        row = existing.get(key)
        if row is not None:
            if row.text_hash != h or row.vector_json != vec:
                row.entity_type = etype
                row.entity_id = eid
                row.source_text = src_text
                row.text_hash = h
                row.vector_json = vec
        else:
            to_add.append(
                SemanticEmbedding(
                    entity_key=key,
                    entity_type=etype,
                    entity_id=eid,
                    source_text=src_text,
                    text_hash=h,
                    vector_json=vec,
                )
            )
    if to_add:
        db.add_all(to_add)
    db.commit()

    # Invalidate in-memory cache for this engine so next query picks up updated vectors.
    bind = db.get_bind()
    try:
        _INDEX_CACHE.pop(bind, None)
    except TypeError:
        pass

    return {
        "base_dishes": len(dishes_by_base),
        "restaurants": len(restaurants),
        "total": len(docs),
    }


def _load_or_build_index(db: Session) -> _EmbeddingIndex:
    bind = db.get_bind()
    rows = db.execute(select(SemanticEmbedding)).scalars().all()
    if not rows:
        sync_semantic_embeddings(db)
        rows = db.execute(select(SemanticEmbedding)).scalars().all()

    cached = None
    try:
        cached = _INDEX_CACHE.get(bind)
    except TypeError:
        cached = None
    if cached is not None and cached[0] == len(rows):
        return cached[1]

    docs = {row.entity_key: row.source_text for row in rows}
    # Derive smooth IDF from persisted source_text so query weighting aligns 1:1 with stored vectors.
    _, idf = _compute_tfidf_vectors(docs)
    dish_vectors: dict[str, dict[str, float]] = {}
    rest_vectors: dict[str, dict[str, float]] = {}
    for row in rows:
        vec = {k: float(v) for k, v in (row.vector_json or {}).items()}
        if row.entity_type == "base_dish":
            dish_vectors[row.entity_id] = vec
        elif row.entity_type == "restaurant":
            rest_vectors[row.entity_id] = vec

    idx = _EmbeddingIndex(dish_vectors=dish_vectors, rest_vectors=rest_vectors, idf=idf)
    try:
        _INDEX_CACHE[bind] = (len(rows), idx)
    except TypeError:
        pass
    return idx


def _has_absent_food_noun(tokens: list[str]) -> bool:
    return any(t in _ABSENT_FOOD_NOUNS for t in tokens)


def _required_protein_synonyms(tokens: list[str]) -> list[tuple[str, ...]]:
    required: list[tuple[str, ...]] = []
    seen: set[tuple[str, ...]] = set()
    for t in tokens:
        group = _EXPLICIT_PROTEIN_TERMS.get(t)
        if group and group not in seen:
            seen.add(group)
            required.append(group)
    return required


def dish_matches_required_proteins(dish_name: str, required_groups: list[tuple[str, ...]]) -> bool:
    if not required_groups:
        return True
    low = (dish_name or "").lower()
    words = set(_TOKEN_RE.findall(low))
    for group in required_groups:
        if not any(g in words for g in group):
            return False
    return True


def semantic_search_scores(
    db: Session,
    query: str,
    *,
    min_score: float = SEMANTIC_MIN_SCORE,
) -> tuple[dict[str, float], dict[str, float], list[tuple[str, ...]]]:
    """Return (base_dish_scores, restaurant_scores, required_protein_groups) for a natural-language query.

    Returns empty dicts immediately if the query names an unavailable food noun (e.g., pizza, sushi, burger).
    """
    q_clean = (query or "").strip().lower()
    tokens = _TOKEN_RE.findall(q_clean)
    if not tokens or _has_absent_food_noun(tokens):
        return {}, {}, []

    content_tokens = [t for t in tokens if len(t) >= 2 and t not in _EMBED_STOP_WORDS and not t.isdigit()]
    if not content_tokens:
        return {}, {}, []

    required_proteins = _required_protein_synonyms(content_tokens)
    wellness_scores = _match_wellness_dish_scores(q_clean, tokens, required_proteins)
    if wellness_scores:
        return wellness_scores, {}, required_proteins

    idx = _load_or_build_index(db)
    q_vec = vectorize_query(q_clean, idx.idf)
    if not q_vec:
        return {}, {}, required_proteins

    dish_scores: dict[str, float] = {}
    for base_name, d_vec in idx.dish_vectors.items():
        if not dish_matches_required_proteins(base_name, required_proteins):
            continue
        score = cosine_similarity_sparse(q_vec, d_vec)
        if score >= min_score:
            dish_scores[base_name] = round(score, 4)

    rest_scores: dict[str, float] = {}
    if not required_proteins:
        for rest_id, r_vec in idx.rest_vectors.items():
            score = cosine_similarity_sparse(q_vec, r_vec)
            if score >= min_score + 0.04:
                rest_scores[rest_id] = round(score, 4)

    return dish_scores, rest_scores, required_proteins
