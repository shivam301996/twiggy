"""Core commerce operations shared by both the REST API and the Twiggy MCP server."""
from __future__ import annotations

from datetime import datetime, timedelta, timezone
from difflib import SequenceMatcher
import math
import re
from typing import Any
import weakref

from sqlalchemy import delete, select, update
from sqlalchemy.orm import Session, joinedload, selectinload

from app.config import settings
from app.embeddings import (
    WELLNESS_INTENT_KEYWORDS,
    dish_matches_required_proteins,
    normalize_base_dish_name,
    semantic_search_scores,
)
from app.guardrails import (
    GuardrailError,
    check_diet_violation,
    check_restaurant_open,
    compute_cart_hash,
    effective_allergens_for_dish,
    enforce_dish_addable,
    evaluate_dish_for_profile,
    frame_untrusted_merchant_data,
    is_high_value,
    strictest_diet,
)
from app.models import (
    Cart,
    CartItem,
    Dish,
    Order,
    OrderEvent,
    OrderPreview,
    Restaurant,
    User,
    new_id,
    utcnow,
)
from app.schemas import normalize_allergens

CANCELLABLE_STATUSES = {"PLACED", "ACCEPTED"}
ORDER_LIFECYCLE = ["PLACED", "ACCEPTED", "PREPARING", "OUT_FOR_DELIVERY", "DELIVERED"]
PAYMENT_METHOD_LABELS: dict[str, str] = {
    "UPI": "UPI",
    "CARD": "Credit / Debit Card",
    "COD": "Cash on Delivery (COD)",
    "NETBANKING": "Net Banking",
    "WALLET": "Wallet",
}
REFUND_CHANNELS: dict[str, tuple[str, str]] = {
    "UPI": ("Original UPI app / linked bank account", "1–3 business days"),
    "CARD": ("Original Credit / Debit Card", "5–7 business days"),
    "NETBANKING": ("Source bank account (Net Banking)", "3–5 business days"),
    "WALLET": ("Original Wallet", "instant to 24 hours"),
    "COD": ("Cash on Delivery (no amount debited)", "no refund required"),
}
AVG_SPEED_KMPH = 22.0
PICKUP_BUFFER_MINS = 5
_QUERY_STOP_WORDS = frozenset({
    "food", "lunch", "dinner", "breakfast", "snack", "snacks", "meal", "dish", "dishes",
    "veg", "vegetarian", "nonveg", "non", "jain", "eggetarian", "spicy", "mild", "light",
    "hot", "cold", "best", "tasty", "nice", "good", "order", "something", "under", "for",
    "with", "and", "near", "me", "please", "some", "any", "show", "give", "want", "find",
    "options", "closer", "within", "km", "away", "instead", "quick", "fast",
})
_GENERIC_FOOD_NAME_WORDS = frozenset({
    "sweet", "sweets", "spice", "spicy", "biryani", "dosa", "chaat",
    "coastal", "masala", "tadka", "healthy", "green", "grill", "tiffin",
})
_WORD_RE = re.compile(r"[a-z0-9]+")
_REPEAT_CHAR_RE = re.compile(r"(.)\1+")
_GENERIC_FOOD_NAME_WORDS_COLLAPSED = frozenset(_REPEAT_CHAR_RE.sub(r"\1", w) for w in _GENERIC_FOOD_NAME_WORDS)
_PROPER_CANONICAL_WORDS = frozenset({
    "bengaluru", "chennai", "delhi", "hyderabad", "mumbai", "pune",
    "chinese", "indian", "hyderabadi", "mysore", "chettinad", "schezwan", "hakka",
})
# Common valid English/Hinglish words that sit within 1-2 edits of DB tokens and must never be rewritten.
_PROTECTED_ENGLISH_WORDS = frozenset({
    "price", "prices", "pricey", "better", "choose", "cheese", "bhai", "slice", "space", "more",
    "medium", "tried", "mile", "miles", "cone", "core", "chills", "chilly", "chill", "desert",
    "deserts", "health", "healthy", "wealthy", "spicy", "spice", "spices", "spiced", "close",
    "closed", "closer", "plate", "plates", "fresh", "small", "large", "order", "orders", "share",
    "taste", "tasty", "sweet", "sweets", "curry", "curries", "combo", "combos", "salad", "salads",
    "roll", "rolls", "bowl", "bowls", "food", "foods", "cafe", "cafes", "fruit", "fruits", "fruity",
    "buttery", "fishy", "peanuts", "corner", "corners", "kitchen", "kitchens", "india", "drink",
    "drinks", "water", "table", "store", "house", "point", "light", "night", "right", "lunch",
    "dinner", "offer", "total", "hours", "match", "brand", "brown", "white", "green", "black",
    "cream", "sauce", "sugar", "salt", "onion", "garlic", "potato", "tomato", "dairy", "gluten",
    "peanut", "shellfish", "vegan", "veg", "egg", "eggs", "jain", "nonveg", "check", "track",
    "clear", "pick", "picks", "find", "show", "give", "want", "need", "like", "love", "have",
    "here", "there", "where", "when", "what", "which", "with", "from", "this", "that", "them",
    "then", "than", "only", "also", "very", "just", "some", "none", "both", "each", "many",
    "much", "even", "ever", "back", "next", "last", "past", "days", "time", "away", "near",
    "city", "home", "work", "bill", "cart", "cost", "costs", "high", "full", "half", "rich",
    "fast", "slow", "warm", "cold", "mild", "hot", "nice", "good", "best", "fine", "well",
    "cool", "kind", "sort", "type", "item", "items", "meal", "meals", "size", "heat", "mood",
    "rain", "rainy", "sunny", "note", "info", "list", "name", "word", "line", "plan", "part",
    "pair", "step", "rate", "late", "date", "mate", "take", "make", "sale", "tile", "pile",
    "file", "bell", "sell", "tell", "call", "wall", "hall", "fall", "ball", "pool", "tool",
    "doll", "sole", "hole", "pole", "gold", "bold", "sold", "told", "fold", "hold", "mice",
    "dice", "twice", "race", "face", "pace", "lace", "care", "dare", "fare", "rare", "bore",
    "sore", "tore", "wore", "role", "done", "gone", "bone", "lone", "tone", "zone", "wide",
    "hide", "ride", "side", "tide", "soup", "rice", "pane", "cane", "lane", "same", "came",
    "game", "fame", "save", "wave", "gave", "move", "mode", "code", "node", "fish", "dish",
    "wish", "beef", "pork", "lamb", "crab", "peas", "nuts", "oats", "rye", "tea", "ice", "oil",
    "jam", "bun", "pie", "cup", "mug", "jar", "can", "bag", "box", "tag", "tip", "fee", "tax",
    "sum", "max", "min", "avg", "eta", "hrs", "sec", "day", "eve", "end", "top", "low", "old",
    "new", "big", "red", "bad", "sad", "mad", "fit", "fat", "hit", "bit", "set", "let", "met",
    "bet", "yet", "get", "got", "put", "cut", "run", "ran", "sit", "sat", "see", "saw", "use",
    "try", "buy", "pay", "say", "may", "ask", "add", "has", "had", "was", "are", "not", "but",
    "and", "for", "nor", "per", "via", "off", "out", "own", "all", "any", "few", "how", "why",
    "who", "its", "our", "his", "her", "she", "him", "you", "one", "two", "six", "ten", "now",
    "too", "yes", "hey", "bye", "wow", "yay", "hmm", "ok", "okay", "thanks", "thank", "please",
    "sorry", "visit", "again", "later", "ready", "wait", "quick", "cheap", "cheaper", "budget",
    "proceed", "payment", "address", "profile", "active", "filter", "strict", "exact", "error",
    "result", "results", "option", "options", "choice", "choices", "reconsider", "instead",
    "anyway", "available", "unavailable", "current", "currently", "confirm", "cancel", "deliver",
    "delivery", "rating", "rated", "stars", "star", "menu", "open", "opens", "opening", "taxes",
    "mins", "minutes", "nearby", "fried", "grilled", "baked", "roast", "steam", "hearty",
    "comfort", "classic", "crispy", "crisp", "creamy", "nutty", "salty", "sour", "tangy", "soft",
    "dark", "paper", "panel", "banner", "manner", "planner", "tanner", "canner", "pager",
    "batter", "bitter", "butter", "cutter", "gutter", "mutter", "outer", "fillet", "billet",
    "mallet", "mullet", "bowel", "barge", "marge", "sarge", "chant", "cornet", "curly", "douse",
    "house", "louse", "mouse", "rouse", "souse", "horse", "forth", "worth", "mouth", "youth",
    "sooth", "greed", "greet", "sheet", "sleet", "tweet", "joint", "paint", "loyal", "especially",
    "bread", "toast", "fries", "dessert", "sprout", "spicey", "chatpata", "nashta", "garam",
    "thanda", "bhejo", "dikhao", "karo", "kuch", "aur", "liye", "subah", "shaam", "raat",
    "kaise", "haal", "hai", "haan", "nahi", "nahin", "chahiye", "khana", "khaana", "parotta",
    "stomach", "tummy", "belly", "gut", "microbiome", "digestion", "digest", "digestive",
    "indigestion", "bloat", "bloated", "bloating", "gas", "gassy", "acidity", "acid", "reflux",
    "heartburn", "gastritis", "nausea", "nauseous", "vomit", "vomiting", "dizzy", "dizziness",
    "lightheaded", "faint", "fainting", "weak", "weakness", "tired", "fatigue", "fatigued",
    "energy", "dehydrated", "dehydration", "hydrate", "hydration", "electrolyte", "electrolytes",
    "headache", "migraine", "hangover", "constipation", "constipated", "diarrhea", "diarrhoea",
    "loose", "motion", "motions", "fever", "flu", "cough", "throat", "sore", "upset", "unwell",
    "ill", "sick", "recovery", "recover", "detox", "fiber", "fibre", "probiotic", "probiotics",
    "prebiotic", "prebiotics", "fermented", "gentle", "bland", "soothe", "soothing", "doctor",
    "medical", "advice", "symptom", "symptoms", "severe", "pain", "cramp", "cramps", "period",
    "chest", "breath", "ginger", "fennel", "saunf", "cumin", "turmeric", "haldi", "tulsi", "honey",
    "mint", "banana", "papaya", "cucumber", "curd", "yogurt", "buttermilk", "chaas", "coconut",
    "oats", "dates", "glucose", "carb", "carbs", "vitamin", "iron", "calcium", "protein", "muscle",
    "workout", "immunity", "immune", "sleep", "calm", "stress", "heavy", "greasy", "oily",
    "carbonated", "caffeine", "chakkar", "kamzori", "thakan", "bukhar", "sardi", "khasi", "pet",
    "eye", "eyes", "eyesight", "vision", "sight", "retina", "strain", "blurred", "blink", "screen",
    "skin", "glow", "acne", "pimple", "pimples", "hair", "hairfall", "dandruff", "scalp", "nail",
    "nails", "bone", "bones", "joint", "joints", "knee", "knees", "heart", "cardiac", "cholesterol",
    "blood", "pressure", "brain", "memory", "focus", "concentration", "insomnia", "anxiety",
    "liver", "kidney", "kidneys", "anemia", "anaemia", "hemoglobin", "diabetes", "diabetic",
    "thyroid", "pcos", "teeth", "tooth", "gum", "gums", "oral", "ulcer", "ulcers", "pms",
    "vertigo", "sinus", "asthma", "lung", "lungs", "inflammation", "swelling", "carrot", "carrots",
    "spinach", "palak", "amla", "almond", "almonds", "walnut", "walnuts", "pumpkin", "citrus",
    "lutein", "zeaxanthin", "carotene", "omega", "antioxidant", "antioxidants", "zinc", "seeds",
    "aankh", "aankhon", "aankhein", "nazar", "baal", "haddi", "haddiyon", "jodon", "dil", "dimag",
    "dimaag", "neend", "khoon", "twacha", "sehat",
})
_CANONICAL_VOCAB_CACHE: weakref.WeakKeyDictionary[Any, dict[str, str]] = weakref.WeakKeyDictionary()


def _collapse_repeats(text: str) -> str:
    return _REPEAT_CHAR_RE.sub(r"\1", text)


def _damerau_levenshtein(a: str, b: str) -> int:
    la, lb = len(a), len(b)
    dp = [[0] * (lb + 1) for _ in range(la + 1)]
    for i in range(la + 1):
        dp[i][0] = i
    for j in range(lb + 1):
        dp[0][j] = j
    for i in range(1, la + 1):
        for j in range(1, lb + 1):
            cost = 0 if a[i - 1] == b[j - 1] else 1
            dp[i][j] = min(dp[i - 1][j] + 1, dp[i][j - 1] + 1, dp[i - 1][j - 1] + cost)
            if i > 1 and j > 1 and a[i - 1] == b[j - 2] and a[i - 2] == b[j - 1]:
                dp[i][j] = min(dp[i][j], dp[i - 2][j - 2] + 1)
    return dp[la][lb]


def _token_match_score(query_tok: str, candidate_words: list[str], candidate_raw: str) -> float:
    """Return match confidence in [0.0, 1.0] for one query token against a candidate string.

    Handles exact substrings, repeated letters (e.g. 'nooodless' -> 'noodles'),
    adjacent transpositions ('noodels'), and small typos ('noodls', 'biriyani', 'chiken')
    without false positives on unrelated foods (e.g. 'burger', 'sushi', 'pizza').
    """
    if not query_tok:
        return 0.0
    # Prevent wellness/symptom terms (e.g. "chakkar", "thakan", "ill") from fuzzy/substring-matching dishes like Hakka Noodles or Chilli Paneer.
    if query_tok in WELLNESS_INTENT_KEYWORDS:
        return 1.0 if query_tok in candidate_words else 0.0
    if query_tok in candidate_raw:
        return 1.0
    if len(query_tok) <= 2:
        return 0.0

    q_col = _collapse_repeats(query_tok)
    best = 0.0
    for word in candidate_words:
        w_col = _collapse_repeats(word)
        if len(q_col) >= 3 and q_col == w_col:
            best = max(best, 0.95)
            continue
        if len(query_tok) < 4 or len(word) < 4:
            continue
        d_raw = _damerau_levenshtein(query_tok, word)
        if d_raw == 1 and sorted(query_tok) == sorted(word):
            best = max(best, 0.90)
            continue
        d_col = _damerau_levenshtein(q_col, w_col)
        max_len = max(len(query_tok), len(word))
        max_col = max(len(q_col), len(w_col))
        if (max_len >= 5 and d_raw == 1) or (max_col >= 5 and d_col == 1):
            best = max(best, round(0.86 - 0.04 * (1 / max_col), 3))
        elif max_col >= 6 and d_col == 2:
            ratio = SequenceMatcher(None, q_col, w_col).ratio()
            if ratio >= 0.78:
                best = max(best, round(0.70 + 0.15 * ratio, 3))
        elif max_col >= 7:
            ratio = SequenceMatcher(None, q_col, w_col).ratio()
            if ratio >= 0.80:
                best = max(best, round(0.68 + 0.15 * ratio, 3))
    return best


def _is_inflection_of(tok: str, canon: str) -> bool:
    """Return True when tok is a valid English singular/plural/inflected form of canon."""
    if not canon.endswith(("s", "x", "z")) and tok == canon + "s":
        return True
    if canon.endswith(("s", "sh", "ch", "x", "z", "o")) and not canon.endswith("es") and tok == canon + "es":
        return True
    if not canon.endswith(("e", "ed")) and tok == canon + "ed":
        return True
    if canon.endswith("e") and not canon.endswith("ed") and tok == canon + "d":
        return True
    if not canon.endswith(("ing", "e")) and tok == canon + "ing":
        return True
    if not canon.endswith(("y", "e", "s")) and tok == canon + "y":
        return True
    if not tok.endswith("s") and canon == tok + "s":
        return True
    if not tok.endswith(("s", "es")) and canon == tok + "es":
        return True
    if len(canon) >= 4 and canon.endswith("y") and tok == canon[:-1] + "ies":
        return True
    if len(canon) >= 4 and canon.endswith("e") and tok in (canon[:-1] + "ing", canon[:-1] + "ed", canon[:-1] + "y"):
        return True
    return False


def _canonical_typo_score(tok: str, canon_low: str) -> float:
    """Strict confidence score in [0.0, 1.0] for replacing a misspelled token with a canonical DB word.

    Avoids the substring-1.0 trap (so truncated typos like 'chines' -> 'chinese' are caught)
    and skips valid English/Hinglish words and standard inflections.
    """
    if not tok or not canon_low or tok == canon_low or tok.isdigit() or canon_low.isdigit():
        return 0.0
    if len(tok) < 3 or len(canon_low) < 3:
        return 0.0
    if tok in _PROTECTED_ENGLISH_WORDS or _is_inflection_of(tok, canon_low):
        return 0.0

    q_col = _collapse_repeats(tok)
    w_col = _collapse_repeats(canon_low)
    if q_col == w_col and (
        len(q_col) >= 3
        or (len(tok) > len(canon_low) and tok.startswith(canon_low))
    ):
        return 0.95
    if len(tok) < 4 or len(canon_low) < 4:
        return 0.0
    d_raw = _damerau_levenshtein(tok, canon_low)
    if d_raw == 1 and sorted(tok) == sorted(canon_low):
        return 0.92
    d_col = _damerau_levenshtein(q_col, w_col)
    max_len = max(len(tok), len(canon_low))
    max_col = max(len(q_col), len(w_col))
    if (max_len >= 5 and d_raw == 1) or (max_col >= 5 and d_col == 1):
        return round(0.86 - 0.04 * (1 / max_col), 3)
    if max_col >= 7 and len(q_col) >= 5 and d_col == 2:
        ratio = SequenceMatcher(None, q_col, w_col).ratio()
        if ratio >= 0.78:
            return round(0.70 + 0.15 * ratio, 3)
    if max_col >= 8 and len(q_col) >= 5 and d_col <= 2:
        ratio = SequenceMatcher(None, q_col, w_col).ratio()
        if ratio >= 0.80:
            return round(0.68 + 0.15 * ratio, 3)
    return 0.0


def _get_canonical_vocab(db: Session) -> dict[str, str]:
    """Return cached lowercase->display canonical word map from the seeded DB."""
    bind = db.get_bind()
    try:
        cached = _CANONICAL_VOCAB_CACHE.get(bind)
    except TypeError:
        cached = None
    if cached:
        return cached

    vocab: dict[str, str] = {}
    for name, city, cuisine in db.execute(select(Restaurant.name, Restaurant.city, Restaurant.cuisine)).all():
        for raw_city_tok in re.findall(r"[A-Za-z]+", city or ""):
            low = raw_city_tok.lower()
            if len(low) >= 3:
                vocab.setdefault(low, raw_city_tok)
        for text in (name or "", cuisine or ""):
            for raw_tok in re.findall(r"[A-Za-z]+", text):
                low = raw_tok.lower()
                if len(low) >= 3:
                    display = raw_tok if low in _PROPER_CANONICAL_WORDS else low
                    vocab.setdefault(low, display)
    for (dish_name,) in db.execute(select(Dish.name)).all():
        for raw_tok in re.findall(r"[A-Za-z]+", dish_name or ""):
            low = raw_tok.lower()
            if len(low) >= 3:
                display = raw_tok if low in _PROPER_CANONICAL_WORDS else low
                vocab.setdefault(low, display)

    if vocab:
        try:
            _CANONICAL_VOCAB_CACHE[bind] = vocab
        except TypeError:
            pass
    return vocab


def _resolve_query_canonical_info(
    db: Session,
    texts: list[str | None],
) -> tuple[dict[str, str], list[str]]:
    """Map misspelled tokens in query/cuisine/city to canonical DB words and list matched DB terms."""
    tokens: list[str] = []
    seen_tok: set[str] = set()
    for text in texts:
        if not text:
            continue
        for tok in _WORD_RE.findall(text.lower()):
            if tok not in seen_tok and tok not in _QUERY_STOP_WORDS and len(tok) >= 3 and not tok.isdigit():
                seen_tok.add(tok)
                tokens.append(tok)
    if not tokens:
        return {}, []

    vocab = _get_canonical_vocab(db)
    corrections: dict[str, str] = {}
    canonical_terms: list[str] = []
    seen_terms: set[str] = set()
    for tok in tokens:
        if tok in vocab:
            display = vocab[tok]
            if display.lower() not in seen_terms:
                seen_terms.add(display.lower())
                canonical_terms.append(display)
            continue
        best_low = ""
        best_score = 0.0
        for cw in vocab:
            score = _canonical_typo_score(tok, cw)
            if score > best_score:
                best_score = score
                best_low = cw
        if best_low and best_score >= 0.80:
            display = vocab[best_low]
            corrections[tok] = display
            if best_low not in seen_terms:
                seen_terms.add(best_low)
                canonical_terms.append(display)
    return corrections, canonical_terms


def _query_match_score(tokens: list[str], candidate_text: str) -> float:
    """Return average token match score in (0, 1] when all tokens match, else 0.0."""
    if not tokens:
        return 1.0
    raw = candidate_text.lower()
    words = _WORD_RE.findall(raw)
    total = 0.0
    for tok in tokens:
        score = _token_match_score(tok, words, raw)
        if score <= 0.0:
            return 0.0
        total += score
    return round(total / len(tokens), 4)


def _as_utc(dt: datetime) -> datetime:
    if dt.tzinfo is None:
        return dt.replace(tzinfo=timezone.utc)
    return dt.astimezone(timezone.utc)


def haversine_km(lat1: float, lng1: float, lat2: float, lng2: float) -> float:
    r = 6371.0
    phi1, phi2 = math.radians(lat1), math.radians(lat2)
    dphi = math.radians(lat2 - lat1)
    dlambda = math.radians(lng2 - lng1)
    a = math.sin(dphi / 2) ** 2 + math.cos(phi1) * math.cos(phi2) * math.sin(dlambda / 2) ** 2
    return r * 2 * math.atan2(math.sqrt(a), math.sqrt(1 - a))


def format_eta(mins: int | None) -> str | None:
    if mins is None:
        return None
    total = max(0, int(round(mins)))
    if total < 60:
        return f"{total} {'min' if total == 1 else 'mins'}"
    hours, rem = divmod(total, 60)
    hr_label = f"{hours} {'hr' if hours == 1 else 'hrs'}"
    if rem == 0:
        return hr_label
    min_label = f"{rem} {'min' if rem == 1 else 'mins'}"
    return f"{hr_label} {min_label}"


def estimate_eta_mins(prep_minutes: int, user_lat: float, user_lng: float, rest_lat: float, rest_lng: float) -> tuple[float, int]:
    dist_km = haversine_km(user_lat, user_lng, rest_lat, rest_lng)
    travel_mins = round((dist_km / AVG_SPEED_KMPH) * 60) + PICKUP_BUFFER_MINS
    return round(dist_km, 2), max(prep_minutes + PICKUP_BUFFER_MINS, prep_minutes + travel_mins)


def _distance_meta(dist_km: float) -> dict[str, Any]:
    threshold = settings.far_distance_threshold_km
    is_far = dist_km > threshold
    return {
        "distance_km": dist_km,
        "is_far": is_far,
        "distance_threshold_km": threshold,
        "distance_warning": (
            f"This restaurant is {dist_km} km away (over {threshold:g} km). "
            "Ask the user whether to reconsider their choice or order it anyway."
            if is_far
            else None
        ),
    }


def _delivery_fee_for_distance(distance_km: float) -> int:
    return max(20, min(69, 20 + round(distance_km * 4)))


def compute_pricing(subtotal: int, distance_km: float, *, delivery_fee: int | None = None) -> dict[str, int]:
    if subtotal <= 0:
        return {"subtotal": 0, "taxes": 0, "delivery_fee": 0, "total": 0}
    resolved_delivery_fee = _delivery_fee_for_distance(distance_km) if delivery_fee is None else max(0, int(delivery_fee))
    taxes = round(subtotal * 0.05)
    total = subtotal + taxes + resolved_delivery_fee
    return {"subtotal": subtotal, "taxes": taxes, "delivery_fee": resolved_delivery_fee, "total": total}


def _sort_highest_rated_then_distance_desc(results: list[dict[str, Any]]) -> list[dict[str, Any]]:
    """Order each relevance bucket with highest-rated restaurant first, then remaining in descending distance."""
    if len(results) <= 1:
        return results
    buckets: dict[tuple[int, float], list[dict[str, Any]]] = {}
    for item in results:
        key = (0 if item["_direct_match"] else 1, -round(item["_match_score"], 2))
        buckets.setdefault(key, []).append(item)
    ordered: list[dict[str, Any]] = []
    for key in sorted(buckets.keys()):
        group = buckets[key]
        if len(group) == 1:
            ordered.extend(group)
            continue
        best_idx = max(
            range(len(group)),
            key=lambda i: (group[i]["rating"], -group[i]["distance_km"]),
        )
        best = group[best_idx]
        rest = [item for i, item in enumerate(group) if i != best_idx]
        rest.sort(key=lambda x: (-x["distance_km"], -x["rating"]))
        ordered.append(best)
        ordered.extend(rest)
    return ordered


def _dish_matches_diet(dish: Dish, diet: str, *, exact_diet_only: bool = False) -> bool:
    if diet == "general":
        return True
    if exact_diet_only:
        if diet == "nonveg":
            return dish.veg_type == "nonveg" and check_diet_violation("nonveg", dish) is None
        if diet == "eggetarian":
            return dish.veg_type == "egg" and check_diet_violation("eggetarian", dish) is None
    if check_diet_violation(diet, dish) is not None:
        return False
    if diet == "nonveg":
        return True
    if diet == "eggetarian":
        return dish.veg_type in ("veg", "egg")
    if diet == "veg":
        return dish.veg_type == "veg"
    if diet == "jain":
        return dish.veg_type == "veg" and bool(dish.jain_friendly)
    return False


def _serialize_dish(dish: Dish, restaurant: Restaurant, user: User, dist_km: float, eta_mins: int) -> dict[str, Any]:
    eval_res = evaluate_dish_for_profile(user.profile, dish, restaurant)
    return {
        "id": dish.id,
        "restaurant_id": dish.restaurant_id,
        "name": dish.name,
        "veg_type": dish.veg_type,
        "jain_friendly": dish.jain_friendly,
        "spice_level": dish.spice_level,
        "allergens": sorted(effective_allergens_for_dish(dish)),
        "price": dish.price,
        "prep_minutes": dish.prep_minutes,
        "rating": dish.rating,
        "estimated_eta_mins": eta_mins,
        "estimated_eta_label": format_eta(eta_mins),
        "distance_km": dist_km,
        "safe_for_user": eval_res["safe_for_user"],
        "blocked_reasons": eval_res["blocked_reasons"],
    }


def search_restaurants_for_user(
    db: Session,
    user: User,
    *,
    query: str | None = None,
    city: str | None = None,
    cuisine: str | None = None,
    diet: str | None = None,
    max_price: int | None = None,
    min_rating: float | None = None,
    max_eta_mins: int | None = None,
    max_distance_km: float | None = None,
    open_only: bool = True,
    min_spice: int | None = None,
    max_spice: int | None = None,
    exclude_allergens: list[str] | None = None,
    exact_diet_only: bool = False,
    sort_by: str = "rating",
    limit: int = 12,
) -> dict[str, Any]:
    profile = user.profile
    target_city = (city or profile.city).strip()
    effective_diet = strictest_diet(profile.diet, diet)
    blocked_allergens = set(normalize_allergens(list(profile.allergens or []) + list(exclude_allergens or [])))
    q = (query or "").strip().lower()
    raw_tokens = _WORD_RE.findall(q)
    q_tokens = [tok for tok in raw_tokens if tok not in _QUERY_STOP_WORDS]
    cuisine_tokens = _WORD_RE.findall((cuisine or "").strip().lower())

    # selectinload avoids repeating restaurant rows 25x over remote Postgres connections
    stmt = select(Restaurant).options(selectinload(Restaurant.dishes))
    if target_city and target_city.lower() != "all":
        stmt = stmt.where(Restaurant.city.ilike(target_city))
    if open_only:
        stmt = stmt.where(Restaurant.is_open.is_(True))
    if min_rating is not None:
        stmt = stmt.where(Restaurant.rating >= min_rating)

    restaurants = db.execute(stmt).scalars().all()
    results: list[dict[str, Any]] = []
    match_mode = "lexical"

    def _collect_matches(
        *,
        semantic_dish_scores: dict[str, float] | None = None,
        semantic_rest_scores: dict[str, float] | None = None,
        required_proteins: list[tuple[str, ...]] | None = None,
    ) -> list[dict[str, Any]]:
        collected: list[dict[str, Any]] = []
        use_semantic = semantic_dish_scores is not None
        for r in restaurants:
            if cuisine_tokens and _query_match_score(cuisine_tokens, r.cuisine) <= 0.0:
                continue
            if use_semantic:
                rest_score = (semantic_rest_scores or {}).get(r.id, 0.0)
            elif q_tokens:
                # Avoid matching unrelated restaurant names (e.g. "Sweet Point 80" for Seafood)
                # when a query only contains generic food, flavor, or category words.
                allow_name_match = not all(
                    t in _GENERIC_FOOD_NAME_WORDS or _collapse_repeats(t) in _GENERIC_FOOD_NAME_WORDS_COLLAPSED
                    for t in q_tokens
                )
                rest_hay = (
                    f"{r.name} {r.cuisine} {r.id}".lower()
                    if allow_name_match
                    else f"{r.cuisine} {r.id}".lower()
                )
                rest_score = _query_match_score(q_tokens, rest_hay)
            else:
                rest_score = 1.0
            matching_dishes: list[tuple[Dish, int, float]] = []
            dist_km = round(haversine_km(profile.lat, profile.lng, r.lat, r.lng), 2)
            if max_distance_km is not None and dist_km > max_distance_km:
                continue

            for d in r.dishes:
                if not _dish_matches_diet(d, effective_diet, exact_diet_only=exact_diet_only):
                    continue
                if blocked_allergens and (blocked_allergens & effective_allergens_for_dish(d)):
                    continue
                if max_price is not None and d.price > max_price:
                    continue
                if min_spice is not None and d.spice_level < min_spice:
                    continue
                if max_spice is not None and d.spice_level > max_spice:
                    continue
                _, eta = estimate_eta_mins(d.prep_minutes, profile.lat, profile.lng, r.lat, r.lng)
                if max_eta_mins is not None and eta > max_eta_mins:
                    continue
                if use_semantic:
                    if required_proteins and not dish_matches_required_proteins(d.name, required_proteins):
                        continue
                    base_name = normalize_base_dish_name(d.name)
                    dish_score = (semantic_dish_scores or {}).get(base_name, 0.0)
                    if dish_score <= 0.0 and rest_score <= 0.0:
                        continue
                else:
                    dish_score = _query_match_score(q_tokens, d.name) if q_tokens else 1.0
                    if q_tokens and rest_score <= 0.0 and dish_score <= 0.0:
                        continue
                matching_dishes.append((d, eta, dish_score))

            if not matching_dishes:
                continue

            min_price = min(d.price for d, _, _ in matching_dishes)
            min_eta = min(eta for _, eta, _ in matching_dishes)
            max_dish_score = max(s for _, _, s in matching_dishes)
            direct_dish_match = bool(q_tokens) and max_dish_score > 0.0
            top_dishes = sorted(
                matching_dishes,
                key=lambda triple: (
                    -triple[2],
                    -triple[0].rating,
                    triple[0].price,
                ),
            )[:3]

            entry: dict[str, Any] = {
                "id": r.id,
                "name": r.name,
                "city": r.city,
                "cuisine": r.cuisine,
                "rating": r.rating,
                "open_hours": r.open_hours,
                "is_open": r.is_open,
                "price_band": r.price_band,
                **_distance_meta(dist_km),
                "estimated_eta_mins": min_eta,
                "estimated_eta_label": format_eta(min_eta),
                "min_dish_price": min_price,
                "matching_dishes_count": len(matching_dishes),
                "_direct_match": direct_dish_match,
                "_match_score": max_dish_score if max_dish_score > 0.0 else rest_score,
                "sample_dishes": [
                    {
                        "id": d.id,
                        "name": d.name,
                        "price": d.price,
                        "spice_level": d.spice_level,
                        "veg_type": d.veg_type,
                        "jain_friendly": d.jain_friendly,
                        "estimated_eta_mins": eta,
                        "estimated_eta_label": format_eta(eta),
                        "rating": d.rating,
                    }
                    for d, eta, _ in top_dishes
                ],
                "untrusted_merchant_data": frame_untrusted_merchant_data(
                    r.description_sanitized, r.has_suspected_injection
                ),
            }
            if use_semantic:
                entry["semantic_score"] = round(max(max_dish_score, rest_score), 3)
            collected.append(entry)
        return collected

    results = _collect_matches()
    if not results and q:
        sem_dishes, sem_rests, req_proteins = semantic_search_scores(db, q)
        if sem_dishes or sem_rests:
            sem_results = _collect_matches(
                semantic_dish_scores=sem_dishes,
                semantic_rest_scores=sem_rests,
                required_proteins=req_proteins,
            )
            if sem_results:
                results = sem_results
                match_mode = "semantic"

    if sort_by == "eta":
        results.sort(key=lambda x: (0 if x["_direct_match"] else 1, -round(x["_match_score"], 2), x["estimated_eta_mins"], -x["rating"]))
    elif sort_by == "price":
        results.sort(key=lambda x: (0 if x["_direct_match"] else 1, -round(x["_match_score"], 2), x["min_dish_price"], -x["rating"]))
    elif sort_by == "distance":
        results.sort(key=lambda x: (0 if x["_direct_match"] else 1, -round(x["_match_score"], 2), x["distance_km"], -x["rating"]))
    else:
        results = _sort_highest_rated_then_distance_desc(results)

    limited = []
    for item in results[: max(1, min(limit, 50))]:
        item.pop("_direct_match", None)
        item.pop("_match_score", None)
        limited.append(item)
    payload: dict[str, Any] = {
        "city": target_city,
        "effective_diet": effective_diet,
        "exact_diet_only": exact_diet_only,
        "excluded_allergens": sorted(blocked_allergens),
        "match_mode": match_mode,
        "total_matches": len(results),
        "restaurants": limited,
    }
    city_for_vocab = None if target_city.lower() == "all" else target_city
    if query or cuisine or city_for_vocab:
        corrections, canonical_terms = _resolve_query_canonical_info(db, [query, cuisine, city_for_vocab])
        if corrections:
            payload["query_corrections"] = corrections
        if canonical_terms:
            payload["canonical_terms"] = canonical_terms
    return payload


def get_menu_for_user(
    db: Session,
    user: User,
    restaurant_id: str,
    *,
    query: str | None = None,
    max_price: int | None = None,
    min_spice: int | None = None,
    max_spice: int | None = None,
    safe_only: bool = False,
    exact_diet_only: bool = False,
) -> dict[str, Any]:
    restaurant = db.execute(
        select(Restaurant).options(selectinload(Restaurant.dishes)).where(Restaurant.id == restaurant_id.strip().upper())
    ).scalar_one_or_none()
    if restaurant is None:
        raise GuardrailError(
            code="RESTAURANT_NOT_FOUND",
            message=f"Restaurant '{restaurant_id}' not found.",
        )

    profile = user.profile
    rest_dist_km = round(haversine_km(profile.lat, profile.lng, restaurant.lat, restaurant.lng), 2)
    q_tokens = _WORD_RE.findall((query or "").strip().lower())
    scored_dishes: list[tuple[float, dict[str, Any]]] = []
    match_mode = "lexical"
    for d in sorted(restaurant.dishes, key=lambda x: (-x.rating, x.price)):
        dish_score = _query_match_score(q_tokens, d.name) if q_tokens else 1.0
        if q_tokens and dish_score <= 0.0:
            continue
        if max_price is not None and d.price > max_price:
            continue
        if min_spice is not None and d.spice_level < min_spice:
            continue
        if max_spice is not None and d.spice_level > max_spice:
            continue
        dist_km, eta = estimate_eta_mins(d.prep_minutes, profile.lat, profile.lng, restaurant.lat, restaurant.lng)
        serialized = _serialize_dish(d, restaurant, user, dist_km, eta)
        if safe_only and not serialized["safe_for_user"]:
            continue
        if exact_diet_only and not _dish_matches_diet(d, profile.diet, exact_diet_only=True):
            continue
        scored_dishes.append((dish_score, serialized))

    if not scored_dishes and query:
        sem_dishes, _, req_proteins = semantic_search_scores(db, query)
        if sem_dishes:
            for d in sorted(restaurant.dishes, key=lambda x: (-x.rating, x.price)):
                if req_proteins and not dish_matches_required_proteins(d.name, req_proteins):
                    continue
                sem_score = sem_dishes.get(normalize_base_dish_name(d.name), 0.0)
                if sem_score <= 0.0:
                    continue
                if max_price is not None and d.price > max_price:
                    continue
                if min_spice is not None and d.spice_level < min_spice:
                    continue
                if max_spice is not None and d.spice_level > max_spice:
                    continue
                dist_km, eta = estimate_eta_mins(d.prep_minutes, profile.lat, profile.lng, restaurant.lat, restaurant.lng)
                serialized = _serialize_dish(d, restaurant, user, dist_km, eta)
                if safe_only and not serialized["safe_for_user"]:
                    continue
                if exact_diet_only and not _dish_matches_diet(d, profile.diet, exact_diet_only=True):
                    continue
                serialized["semantic_score"] = round(sem_score, 3)
                scored_dishes.append((sem_score, serialized))
            if scored_dishes:
                match_mode = "semantic"

    scored_dishes.sort(key=lambda pair: (-pair[0], -pair[1]["rating"], pair[1]["price"]))
    dishes_out = [d for _, d in scored_dishes]

    payload: dict[str, Any] = {
        "restaurant": {
            "id": restaurant.id,
            "name": restaurant.name,
            "city": restaurant.city,
            "cuisine": restaurant.cuisine,
            "rating": restaurant.rating,
            "open_hours": restaurant.open_hours,
            "is_open": restaurant.is_open,
            "price_band": restaurant.price_band,
            **_distance_meta(rest_dist_km),
            "untrusted_merchant_data": frame_untrusted_merchant_data(
                restaurant.description_sanitized, restaurant.has_suspected_injection
            ),
        },
        "user_profile_applied": {
            "diet": profile.diet,
            "allergens": list(profile.allergens or []),
        },
        "match_mode": match_mode,
        "total_dishes": len(dishes_out),
        "dishes": dishes_out,
    }
    if query:
        corrections, canonical_terms = _resolve_query_canonical_info(db, [query])
        if corrections:
            payload["query_corrections"] = corrections
        if canonical_terms:
            payload["canonical_terms"] = canonical_terms
    return payload


def _get_or_create_cart(db: Session, user: User) -> Cart:
    cart = db.execute(
        select(Cart)
        .options(joinedload(Cart.items).joinedload(CartItem.dish).joinedload(Dish.restaurant))
        .where(Cart.user_id == user.id)
        .execution_options(populate_existing=True)
    ).unique().scalar_one_or_none()
    if cart is None:
        cart = Cart(user_id=user.id, restaurant_id=None)
        db.add(cart)
        db.flush()
    return cart


def _cart_item_restaurant(db: Session, item: CartItem, fallback_restaurant: Restaurant | None = None) -> Restaurant | None:
    if item.dish is not None and item.dish.restaurant is not None:
        return item.dish.restaurant
    if item.dish is not None:
        return db.get(Restaurant, item.dish.restaurant_id)
    return fallback_restaurant


def _serialize_cart_restaurant(restaurant: Restaurant, dist_km: float) -> dict[str, Any]:
    return {
        "id": restaurant.id,
        "name": restaurant.name,
        "city": restaurant.city,
        "is_open": restaurant.is_open,
        **_distance_meta(dist_km),
    }


def _unique_order_restaurants(order: Order) -> list[str]:
    names: list[str] = []
    seen: set[str] = set()
    for item in order.items_snapshot or []:
        rname = item.get("restaurant_name")
        if rname and rname not in seen:
            seen.add(rname)
            names.append(str(rname))
    if not names:
        fallback = order.restaurant.name if order.restaurant else order.restaurant_id
        names.append(fallback)
    return names


def _invalidate_pending_previews(db: Session, user_id: str) -> None:
    db.execute(
        update(OrderPreview)
        .where(OrderPreview.user_id == user_id, OrderPreview.status == "PENDING")
        .values(status="INVALIDATED")
    )


def view_cart_for_user(db: Session, user: User) -> dict[str, Any]:
    cart = _get_or_create_cart(db, user)
    if not cart.items:
        return {
            "cart_id": cart.id,
            "restaurant": None,
            "restaurants": [],
            "is_multi_restaurant": False,
            "items": [],
            "subtotal": 0,
            "taxes": 0,
            "delivery_fee": 0,
            "total": 0,
            "estimated_eta_mins": None,
            "budget_exceeded": False,
            "default_budget": user.profile.default_budget,
            "requires_high_value_ack": False,
        }

    primary_restaurant = db.get(Restaurant, cart.restaurant_id) if cart.restaurant_id else None
    profile = user.profile
    items_out: list[dict[str, Any]] = []
    subtotal = 0
    max_eta = 0
    restaurants_by_id: dict[str, Restaurant] = {}
    rest_dist_km: dict[str, float] = {}
    rest_max_prep: dict[str, int] = {}

    for item in cart.items:
        dish = item.dish
        item_rest = _cart_item_restaurant(db, item, primary_restaurant)
        if item_rest is not None and item_rest.id not in restaurants_by_id:
            restaurants_by_id[item_rest.id] = item_rest
            rest_dist_km[item_rest.id] = round(
                haversine_km(profile.lat, profile.lng, item_rest.lat, item_rest.lng), 2
            )
            rest_max_prep[item_rest.id] = dish.prep_minutes
        elif item_rest is not None:
            rest_max_prep[item_rest.id] = max(rest_max_prep[item_rest.id], dish.prep_minutes)

        line_total = item.unit_price * item.quantity
        subtotal += line_total
        eval_res = evaluate_dish_for_profile(profile, dish, item_rest)
        items_out.append(
            {
                "dish_id": dish.id,
                "name": dish.name,
                "restaurant_id": item_rest.id if item_rest else dish.restaurant_id,
                "restaurant_name": item_rest.name if item_rest else dish.restaurant_id,
                "quantity": item.quantity,
                "unit_price": item.unit_price,
                "line_total": line_total,
                "veg_type": dish.veg_type,
                "jain_friendly": dish.jain_friendly,
                "spice_level": dish.spice_level,
                "allergens": sorted(effective_allergens_for_dish(dish)),
                "safe_for_user": eval_res["safe_for_user"],
                "blocked_reasons": eval_res["blocked_reasons"],
                "notes": item.notes,
            }
        )

    ordered_rest_ids: list[str] = []
    if primary_restaurant is not None and primary_restaurant.id in restaurants_by_id:
        ordered_rest_ids.append(primary_restaurant.id)
    for rid in restaurants_by_id:
        if rid not in ordered_rest_ids:
            ordered_rest_ids.append(rid)

    restaurants_out: list[dict[str, Any]] = []
    total_delivery_fee = 0
    max_dist_km = 0.0
    for rid in ordered_rest_ids:
        r_obj = restaurants_by_id[rid]
        r_dist, r_eta = estimate_eta_mins(rest_max_prep[rid], profile.lat, profile.lng, r_obj.lat, r_obj.lng)
        rest_dist_km[rid] = r_dist
        max_dist_km = max(max_dist_km, r_dist)
        max_eta = max(max_eta, r_eta)
        total_delivery_fee += _delivery_fee_for_distance(r_dist)
        restaurants_out.append(_serialize_cart_restaurant(r_obj, r_dist))

    eta_mins = max_eta if ordered_rest_ids else 30
    pricing = compute_pricing(subtotal, max_dist_km, delivery_fee=total_delivery_fee if ordered_rest_ids else None)
    total = pricing["total"]

    primary_out = restaurants_out[0] if restaurants_out else None
    is_multi = len(restaurants_out) > 1
    if primary_out and is_multi:
        far_rest = next((r for r in restaurants_out if r.get("is_far")), None)
        if far_rest and not primary_out.get("is_far"):
            primary_out = {
                **primary_out,
                "is_far": True,
                "distance_km": far_rest["distance_km"],
                "distance_warning": far_rest["distance_warning"],
            }

    return {
        "cart_id": cart.id,
        "restaurant": primary_out,
        "restaurants": restaurants_out,
        "is_multi_restaurant": is_multi,
        "items": items_out,
        **pricing,
        "estimated_eta_mins": eta_mins,
        "estimated_eta_label": format_eta(eta_mins),
        "default_budget": profile.default_budget,
        "budget_exceeded": total > profile.default_budget,
        "requires_high_value_ack": is_high_value(total),
        "high_value_threshold": settings.high_value_threshold_inr,
    }


def add_to_cart_for_user(
    db: Session,
    user: User,
    dish_id: str,
    quantity: int = 1,
    notes: str = "",
    replace_cart: bool = False,
    allow_multi_restaurant: bool = False,
) -> dict[str, Any]:
    if quantity < 1 or quantity > 50:
        raise GuardrailError(code="INVALID_QUANTITY", message="Quantity must be between 1 and 50.")

    dish = db.get(Dish, dish_id.strip().upper())
    if dish is None:
        raise GuardrailError(code="DISH_NOT_FOUND", message=f"Dish '{dish_id}' not found.")

    restaurant = db.get(Restaurant, dish.restaurant_id)
    if restaurant is None:
        raise GuardrailError(code="RESTAURANT_NOT_FOUND", message=f"Restaurant for dish '{dish_id}' not found.")

    # Deterministic safety & open-restaurant enforcement BEFORE any mutation
    enforce_dish_addable(user.profile, dish, restaurant)

    cart = _get_or_create_cart(db, user)
    existing_rest_ids = {
        (item.dish.restaurant_id if item.dish is not None else cart.restaurant_id)
        for item in cart.items
        if (item.dish is not None and item.dish.restaurant_id) or cart.restaurant_id
    }
    is_different_restaurant = bool(cart.items and restaurant.id not in existing_rest_ids)
    if is_different_restaurant:
        if replace_cart:
            db.execute(delete(CartItem).where(CartItem.cart_id == cart.id))
            db.flush()
            cart.items.clear()
            cart.restaurant_id = restaurant.id
        elif not allow_multi_restaurant:
            current_rest = db.get(Restaurant, cart.restaurant_id) if cart.restaurant_id else None
            current_rest_name = current_rest.name if current_rest else (cart.restaurant_id or "another restaurant")
            raise GuardrailError(
                code="DIFFERENT_RESTAURANT_IN_CART",
                message=(
                    f"Your cart currently has items from {current_rest_name}. "
                    f"'{dish.name}' is from {restaurant.name}, a different restaurant."
                ),
                details={
                    "current_restaurant_id": cart.restaurant_id,
                    "current_restaurant_name": current_rest_name,
                    "new_restaurant_id": restaurant.id,
                    "new_restaurant_name": restaurant.name,
                    "new_dish_id": dish.id,
                    "new_dish_name": dish.name,
                },
            )
    elif not cart.restaurant_id:
        cart.restaurant_id = restaurant.id

    existing = next((i for i in cart.items if i.dish_id == dish.id), None)
    if existing:
        existing.quantity += quantity
        existing.unit_price = dish.price
        if notes:
            existing.notes = notes[:255]
    else:
        item = CartItem(
            cart_id=cart.id,
            dish_id=dish.id,
            quantity=quantity,
            unit_price=dish.price,
            notes=notes[:255],
        )
        db.add(item)

    _invalidate_pending_previews(db, user.id)
    db.commit()
    db.expire(cart, ["items"])
    return view_cart_for_user(db, user)


def update_cart_item_for_user(db: Session, user: User, dish_id: str, quantity: int) -> dict[str, Any]:
    if quantity < 0 or quantity > 50:
        raise GuardrailError(code="INVALID_QUANTITY", message="Quantity must be between 0 and 50.")

    cart = _get_or_create_cart(db, user)
    target = next((i for i in cart.items if i.dish_id == dish_id.strip().upper()), None)
    if target is None:
        raise GuardrailError(code="ITEM_NOT_IN_CART", message=f"Dish '{dish_id}' is not in your cart.")

    if quantity == 0:
        db.delete(target)
        remaining = [i for i in cart.items if i.dish_id != target.dish_id]
        if not remaining:
            cart.restaurant_id = None
        else:
            remaining_rest_ids = {i.dish.restaurant_id for i in remaining if i.dish is not None}
            if cart.restaurant_id not in remaining_rest_ids and remaining[0].dish is not None:
                cart.restaurant_id = remaining[0].dish.restaurant_id
    else:
        target.quantity = quantity

    _invalidate_pending_previews(db, user.id)
    db.commit()
    db.expire(cart, ["items"])
    return view_cart_for_user(db, user)


def remove_from_cart_for_user(db: Session, user: User, dish_id: str) -> dict[str, Any]:
    return update_cart_item_for_user(db, user, dish_id, 0)


def clear_cart_for_user(db: Session, user: User) -> dict[str, Any]:
    cart = _get_or_create_cart(db, user)
    db.execute(delete(CartItem).where(CartItem.cart_id == cart.id))
    cart.restaurant_id = None
    _invalidate_pending_previews(db, user.id)
    db.commit()
    db.expire(cart, ["items"])
    return view_cart_for_user(db, user)


def preview_order_for_user(db: Session, user: User) -> dict[str, Any]:
    cart = _get_or_create_cart(db, user)
    if not cart.items or not cart.restaurant_id:
        raise GuardrailError(code="EMPTY_CART", message="Your cart is empty. Add at least one dish first.")

    restaurant = db.get(Restaurant, cart.restaurant_id)
    if restaurant is None:
        raise GuardrailError(code="RESTAURANT_NOT_FOUND", message="Restaurant for your cart no longer exists.")

    # Re-validate every single item against its own restaurant's live open status & profile
    checked_rests: dict[str, Restaurant] = {}
    for item in cart.items:
        item_rest = _cart_item_restaurant(db, item, restaurant)
        if item_rest is None:
            raise GuardrailError(code="RESTAURANT_NOT_FOUND", message="Restaurant for a cart item no longer exists.")
        if item_rest.id not in checked_rests:
            check_restaurant_open(item_rest)
            checked_rests[item_rest.id] = item_rest
        enforce_dish_addable(user.profile, item.dish, item_rest)

    cart_view = view_cart_for_user(db, user)
    cart_hash = compute_cart_hash(restaurant.id, cart_view["items"])
    _invalidate_pending_previews(db, user.id)

    expires_at = utcnow() + timedelta(seconds=settings.confirmation_ttl_seconds)
    preview = OrderPreview(
        confirmation_id=new_id("prev_"),
        user_id=user.id,
        restaurant_id=restaurant.id,
        cart_snapshot=cart_view,
        cart_hash=cart_hash,
        subtotal=cart_view["subtotal"],
        taxes=cart_view["taxes"],
        delivery_fee=cart_view["delivery_fee"],
        total=cart_view["total"],
        delivery_eta_mins=cart_view["estimated_eta_mins"],
        requires_high_value_ack=cart_view["requires_high_value_ack"],
        status="PENDING",
        expires_at=expires_at,
    )
    db.add(preview)
    db.commit()

    warnings: list[str] = []
    restaurants_list = cart_view.get("restaurants") or []
    far_restaurants = [r for r in restaurants_list if r.get("is_far")]
    requires_distance_ack = bool(far_restaurants)
    for far_rest in far_restaurants:
        warnings.append(
            f"FAR RESTAURANT ({far_rest.get('distance_km')} km): {far_rest.get('name')} is more than "
            f"{settings.far_distance_threshold_km:g} km away. Please confirm if you want to reconsider "
            "your choice or order it anyway."
        )
    if cart_view["budget_exceeded"]:
        warnings.append(
            f"Order total ₹{cart_view['total']} exceeds your default budget of ₹{user.profile.default_budget}."
        )
    if preview.requires_high_value_ack:
        warnings.append(
            f"HIGH-VALUE ORDER: Total ₹{cart_view['total']} exceeds ₹{settings.high_value_threshold_inr}. "
            "Ask the user to explicitly confirm this exact amount before calling place_order with high_value_confirmed=true."
        )

    rest_label = " + ".join(r["name"] for r in restaurants_list) if restaurants_list else restaurant.name

    return {
        "confirmation_id": preview.confirmation_id,
        "expires_at": preview.expires_at.isoformat(),
        "ttl_seconds": settings.confirmation_ttl_seconds,
        "restaurant": cart_view["restaurant"],
        "restaurants": restaurants_list,
        "is_multi_restaurant": bool(cart_view.get("is_multi_restaurant")),
        "delivery_address": user.profile.address,
        "items": cart_view["items"],
        "subtotal": preview.subtotal,
        "taxes": preview.taxes,
        "delivery_fee": preview.delivery_fee,
        "total": preview.total,
        "estimated_eta_mins": preview.delivery_eta_mins,
        "estimated_eta_label": format_eta(preview.delivery_eta_mins),
        "budget_exceeded": cart_view["budget_exceeded"],
        "requires_high_value_ack": preview.requires_high_value_ack,
        "requires_distance_ack": requires_distance_ack,
        "warnings": warnings,
        "prompt_for_user": (
            f"Please confirm placing this order from {rest_label} for ₹{preview.total} "
            f"(ETA ~{format_eta(preview.delivery_eta_mins)}) to {user.profile.address}."
        ),
    }


def _normalize_payment_method(payment_method: str | None) -> str | None:
    if payment_method is None:
        return None
    normalized = payment_method.strip().upper().replace("-", "").replace("_", "").replace(" ", "")
    aliases = {
        "UPI": "UPI",
        "CARD": "CARD",
        "CREDITCARD": "CARD",
        "DEBITCARD": "CARD",
        "COD": "COD",
        "CASHONDELIVERY": "COD",
        "NETBANKING": "NETBANKING",
        "WALLET": "WALLET",
    }
    if normalized not in aliases:
        raise GuardrailError(
            code="INVALID_PAYMENT_METHOD",
            message=(
                f"Unsupported payment method '{payment_method}'. "
                "Choose one of: UPI, CARD, COD, NETBANKING, WALLET."
            ),
        )
    return aliases[normalized]


def compute_refund_breakdown(order: Order) -> dict[str, Any]:
    pm = (order.payment_method or "").upper() if order.payment_method else None
    channel, eta = REFUND_CHANNELS.get(pm or "", ("Original payment method", "3–5 business days"))
    if pm == "COD":
        return {
            "amount_debited": 0,
            "gst_deducted": 0,
            "delivery_handling_fee_deducted": 0,
            "order_gst": order.taxes,
            "order_delivery_handling_fee": order.delivery_fee,
            "amount_returned": 0,
            "refund_channel": channel,
            "refund_eta": eta,
            "refund_status": "NOT_APPLICABLE",
        }
    amount_returned = max(0, order.total - order.taxes - order.delivery_fee)
    return {
        "amount_debited": order.total,
        "gst_deducted": order.taxes,
        "delivery_handling_fee_deducted": order.delivery_fee,
        "order_gst": order.taxes,
        "order_delivery_handling_fee": order.delivery_fee,
        "amount_returned": amount_returned,
        "refund_channel": channel,
        "refund_eta": eta,
        "refund_status": "INITIATED",
    }


def _serialize_order(order: Order) -> dict[str, Any]:
    pm = order.payment_method
    pm_label = PAYMENT_METHOD_LABELS.get(pm, pm) if pm else None
    refund_info = compute_refund_breakdown(order)
    is_cancelled = order.status == "CANCELLED"
    restaurant_names = _unique_order_restaurants(order)
    is_multi = len(restaurant_names) > 1
    display_restaurant_name = " + ".join(restaurant_names)
    return {
        "order_id": order.id,
        "restaurant_id": order.restaurant_id,
        "restaurant_name": display_restaurant_name,
        "restaurant_names": restaurant_names,
        "is_multi_restaurant": is_multi,
        "confirmation_id": order.confirmation_id,
        "status": order.status,
        "subtotal": order.subtotal,
        "taxes": order.taxes,
        "delivery_fee": order.delivery_fee,
        "total": order.total,
        "payment_method": pm,
        "payment_method_label": pm_label,
        "refund_amount": order.refund_amount if is_cancelled else None,
        "refund_channel": order.refund_channel if is_cancelled else refund_info["refund_channel"],
        "refund_status": order.refund_status if is_cancelled else None,
        "refund_eta": refund_info["refund_eta"],
        "refund_breakdown": refund_info,
        "delivery_eta_mins": order.delivery_eta_mins,
        "delivery_eta_label": format_eta(order.delivery_eta_mins),
        "delivery_address": order.delivery_address,
        "items": order.items_snapshot,
        "placed_at": _as_utc(order.placed_at).isoformat(),
        "updated_at": _as_utc(order.updated_at).isoformat(),
        "cancelled_at": _as_utc(order.cancelled_at).isoformat() if order.cancelled_at else None,
        "cancel_reason": order.cancel_reason,
        "events": [
            {
                "status": ev.status,
                "message": ev.message,
                "created_at": _as_utc(ev.created_at).isoformat(),
            }
            for ev in order.events
        ],
    }


def place_order_for_user(
    db: Session,
    user: User,
    confirmation_id: str,
    high_value_confirmed: bool = False,
    payment_method: str | None = None,
) -> dict[str, Any]:
    if not confirmation_id or not confirmation_id.strip():
        raise GuardrailError(
            code="CONFIRMATION_REQUIRED",
            message="place_order requires a valid confirmation_id returned by preview_order.",
        )

    normalized_payment_method = _normalize_payment_method(payment_method)
    cid = confirmation_id.strip()
    preview = db.get(OrderPreview, cid)
    if preview is None or preview.user_id != user.id:
        raise GuardrailError(
            code="INVALID_CONFIRMATION_ID",
            message="Invalid confirmation_id. Call preview_order to obtain a fresh confirmation_id.",
        )
    if preview.status != "PENDING":
        raise GuardrailError(
            code="CONFIRMATION_NOT_ACTIVE",
            message=f"confirmation_id is no longer valid (status: {preview.status}). Call preview_order again.",
        )
    if _as_utc(preview.expires_at) <= utcnow():
        preview.status = "EXPIRED"
        db.commit()
        raise GuardrailError(
            code="CONFIRMATION_EXPIRED",
            message="confirmation_id has expired. Call preview_order to generate a fresh confirmation.",
        )

    # Verify live cart still matches the preview hash
    cart = _get_or_create_cart(db, user)
    if not cart.items or not cart.restaurant_id:
        raise GuardrailError(code="EMPTY_CART", message="Cart is empty and no longer matches the preview.")
    current_items = [
        {"dish_id": i.dish_id, "quantity": i.quantity, "unit_price": i.unit_price}
        for i in cart.items
    ]
    if compute_cart_hash(cart.restaurant_id, current_items) != preview.cart_hash:
        preview.status = "INVALIDATED"
        db.commit()
        raise GuardrailError(
            code="CART_CHANGED_SINCE_PREVIEW",
            message="Your cart changed after preview_order. Call preview_order again to confirm the new total.",
        )

    restaurant = db.get(Restaurant, preview.restaurant_id)
    if restaurant is None:
        raise GuardrailError(code="RESTAURANT_NOT_FOUND", message="Restaurant no longer exists.")

    # Re-verify open status + diet + allergens for every item against its own restaurant right before commit
    checked_rests: dict[str, Restaurant] = {}
    for item in cart.items:
        item_rest = _cart_item_restaurant(db, item, restaurant)
        if item_rest is None:
            raise GuardrailError(code="RESTAURANT_NOT_FOUND", message="Restaurant for a cart item no longer exists.")
        if item_rest.id not in checked_rests:
            check_restaurant_open(item_rest)
            checked_rests[item_rest.id] = item_rest
        enforce_dish_addable(user.profile, item.dish, item_rest)

    # Hard ₹2,000 confirmation gate enforced in code
    if preview.requires_high_value_ack and not high_value_confirmed:
        raise GuardrailError(
            code="HIGH_VALUE_CONFIRMATION_REQUIRED",
            message=(
                f"Order total ₹{preview.total} exceeds ₹{settings.high_value_threshold_inr}. "
                "Explicitly confirm this amount and pass high_value_confirmed=true."
            ),
            details={"total": preview.total, "threshold": settings.high_value_threshold_inr},
        )

    # Atomic single-use transition (prevents replay/double-submit races)
    updated = db.execute(
        update(OrderPreview)
        .where(
            OrderPreview.confirmation_id == cid,
            OrderPreview.user_id == user.id,
            OrderPreview.status == "PENDING",
        )
        .values(status="CONSUMED", consumed_at=utcnow())
    )
    if updated.rowcount != 1:
        db.rollback()
        raise GuardrailError(
            code="CONFIRMATION_ALREADY_USED",
            message="This confirmation_id has already been consumed.",
        )

    order = Order(
        id=new_id("ord_"),
        user_id=user.id,
        restaurant_id=restaurant.id,
        confirmation_id=cid,
        status="PLACED",
        subtotal=preview.subtotal,
        taxes=preview.taxes,
        delivery_fee=preview.delivery_fee,
        total=preview.total,
        delivery_eta_mins=preview.delivery_eta_mins,
        # Always bind to authenticated user's profile address — never untrusted merchant text!
        delivery_address=user.profile.address,
        items_snapshot=preview.cart_snapshot.get("items", []),
        payment_method=normalized_payment_method,
    )
    db.add(order)
    db.flush()
    pm_suffix = (
        f" via {PAYMENT_METHOD_LABELS.get(normalized_payment_method, normalized_payment_method)}"
        if normalized_payment_method
        else ""
    )
    order_rest_names = _unique_order_restaurants(order)
    order_rest_label = " + ".join(order_rest_names)
    db.add(
        OrderEvent(
            order_id=order.id,
            status="PLACED",
            message=f"Order placed with {order_rest_label} for ₹{order.total}{pm_suffix}.",
        )
    )
    # Clear cart
    db.execute(delete(CartItem).where(CartItem.cart_id == cart.id))
    cart.restaurant_id = None
    db.commit()

    fresh = db.execute(
        select(Order)
        .options(joinedload(Order.events), joinedload(Order.restaurant))
        .where(Order.id == order.id)
    ).unique().scalar_one()
    return _serialize_order(fresh)


def list_recent_orders_summary(db: Session, user: User, limit: int = 3) -> list[dict[str, Any]]:
    """Lightweight order memory query without joining order events (faster chat startup)."""
    orders = (
        db.execute(
            select(Order)
            .options(joinedload(Order.restaurant))
            .where(Order.user_id == user.id)
            .order_by(Order.placed_at.desc())
            .limit(max(1, min(limit, 10)))
        )
        .scalars()
        .all()
    )
    return [
        {
            "order_id": o.id,
            "restaurant_id": o.restaurant_id,
            "restaurant_name": o.restaurant.name if o.restaurant else o.restaurant_id,
            "status": o.status,
            "total": o.total,
            "items": o.items_snapshot,
        }
        for o in orders
    ]


def list_orders_for_user(db: Session, user: User, limit: int = 20) -> list[dict[str, Any]]:
    orders = (
        db.execute(
            select(Order)
            .options(joinedload(Order.events), joinedload(Order.restaurant))
            .where(Order.user_id == user.id)
            .order_by(Order.placed_at.desc())
            .limit(max(1, min(limit, 50)))
        )
        .unique()
        .scalars()
        .all()
    )
    return [_serialize_order(o) for o in orders]


def track_order_for_user(db: Session, user: User, order_id: str | None = None) -> dict[str, Any]:
    stmt = (
        select(Order)
        .options(joinedload(Order.events), joinedload(Order.restaurant))
        .where(Order.user_id == user.id)
    )
    if order_id and order_id.strip():
        stmt = stmt.where(Order.id == order_id.strip())
    else:
        stmt = stmt.order_by(Order.placed_at.desc()).limit(1)

    order = db.execute(stmt).unique().scalar_one_or_none()
    if order is None:
        raise GuardrailError(
            code="ORDER_NOT_FOUND",
            message="Order not found for your account.",
        )
    return _serialize_order(order)


def cancel_order_for_user(
    db: Session, user: User, order_id: str, reason: str | None = None
) -> dict[str, Any]:
    order = db.execute(
        select(Order)
        .options(joinedload(Order.events), joinedload(Order.restaurant))
        .where(Order.id == order_id.strip(), Order.user_id == user.id)
    ).unique().scalar_one_or_none()
    if order is None:
        raise GuardrailError(code="ORDER_NOT_FOUND", message="Order not found for your account.")
    if order.status not in CANCELLABLE_STATUSES:
        raise GuardrailError(
            code="ORDER_NOT_CANCELLABLE",
            message=f"Order {order.id} cannot be cancelled in status '{order.status}'.",
            details={"order_id": order.id, "status": order.status},
        )

    refund = compute_refund_breakdown(order)
    order.status = "CANCELLED"
    order.cancelled_at = utcnow()
    order.cancel_reason = (reason or "Cancelled by user").strip()[:255]
    order.refund_amount = refund["amount_returned"]
    order.refund_channel = refund["refund_channel"]
    order.refund_status = refund["refund_status"]
    if order.payment_method == "COD":
        ev_msg = (
            f"Order cancelled: {order.cancel_reason}. "
            "No amount was debited (Cash on Delivery); refund amount is ₹0."
        )
    else:
        ev_msg = (
            f"Order cancelled: {order.cancel_reason}. "
            f"Refund of ₹{refund['amount_returned']} "
            f"(excl. GST ₹{order.taxes} and delivery/handling fee ₹{order.delivery_fee}) "
            f"will be returned to your preferred source ({refund['refund_eta']})."
        )
    db.add(
        OrderEvent(
            order_id=order.id,
            status="CANCELLED",
            message=ev_msg,
        )
    )
    db.commit()
    db.refresh(order)
    return _serialize_order(order)
