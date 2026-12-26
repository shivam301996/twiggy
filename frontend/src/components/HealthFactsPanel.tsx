"use client";

import { useEffect, useState } from "react";
import {
  ArrowUpRight,
  ChevronLeft,
  ChevronRight,
  Droplets,
  HeartPulse,
  Leaf,
  Sun,
  Wind,
  Zap,
} from "lucide-react";

type FactCategory =
  | "Gut Health"
  | "Digestion"
  | "Hydration"
  | "Energy"
  | "Heart & Wellness"
  | "Mindful Eating";

interface HealthFact {
  id: string;
  category: FactCategory;
  title: string;
  fact: string;
  tip: string;
  prompt: string;
}

const CATEGORY_ICONS: Record<FactCategory, typeof Leaf> = {
  "Gut Health": Leaf,
  Digestion: Wind,
  Hydration: Droplets,
  Energy: Zap,
  "Heart & Wellness": HeartPulse,
  "Mindful Eating": Sun,
};

const HEALTH_FACTS: HealthFact[] = [
  {
    id: "fermented-gut",
    category: "Gut Health",
    title: "Fermented foods support gut balance",
    fact: "Plain curd (dahi), buttermilk (chaas), idli, and dosa batter contain beneficial live cultures from fermentation that help support a diverse gut microbiome.",
    tip: "Pair fresh curd with lunch or sip unsweetened chaas after a heavier meal.",
    prompt: "Suggest a light meal with curd, chaas, or fermented food",
  },
  {
    id: "ginger-digestion",
    category: "Digestion",
    title: "Ginger helps ease mild nausea & sluggish digestion",
    fact: "Fresh ginger contains gingerol, a natural compound studied for soothing mild stomach discomfort and supporting smoother gastric emptying.",
    tip: "Sip warm ginger water or pick mildly spiced dishes seasoned with fresh ginger.",
    prompt: "What's good for mild stomach discomfort?",
  },
  {
    id: "protein-fiber-energy",
    category: "Energy",
    title: "Protein + fiber keeps energy steadier",
    fact: "Pairing complex carbs (like dal, oats, brown rice, or whole-wheat roti) with protein and fiber slows digestion and helps prevent sharp post-meal energy crashes.",
    tip: "Combine rice or roti with dal, paneer, sprouts, eggs, or curd for longer-lasting fullness.",
    prompt: "Suggest a balanced high-protein and fiber meal",
  },
  {
    id: "hydration-dizziness",
    category: "Hydration",
    title: "Mild dehydration can mimic fatigue or dizziness",
    fact: "Even slight fluid loss can cause lightheadedness, headaches, or low focus — and the body sometimes mistakes thirst for sudden hunger.",
    tip: "Try water, tender coconut water, or lightly salted nimbu paani alongside a light snack.",
    prompt: "Feeling dizzy — what should I eat or drink?",
  },
  {
    id: "fennel-bloating",
    category: "Digestion",
    title: "Fennel seeds (saunf) can ease occasional bloating",
    fact: "Roasted fennel seeds and warm fennel or jeera infusions help relax the digestive tract, which is why they are a timeless post-meal habit.",
    tip: "Enjoy light, less oily meals with gentle herbs when you feel bloated or overly full.",
    prompt: "Feeling bloated — what to eat?",
  },
  {
    id: "prebiotic-fiber",
    category: "Gut Health",
    title: "Prebiotic fibers feed your good bacteria",
    fact: "Everyday foods like bananas, oats, legumes, onions, and garlic carry prebiotic fibers that nourish beneficial gut microbes and support regular digestion.",
    tip: "Aim for a mix of cooked veggies, dals, and whole fruit across your day.",
    prompt: "Suggest a gut-friendly vegetarian meal",
  },
  {
    id: "eat-slowly",
    category: "Mindful Eating",
    title: "Fullness signals take about 15–20 minutes",
    fact: "Eating quickly can outpace your gut-to-brain satiety hormones, making it easy to feel uncomfortably stuffed shortly after finishing.",
    tip: "Pause briefly between bites and notice aroma and texture so satisfaction catches up.",
    prompt: "Suggest a light, satisfying meal for today",
  },
  {
    id: "vit-c-iron",
    category: "Energy",
    title: "Vitamin C boosts plant-based iron absorption",
    fact: "Iron from dal, spinach, chana, and other plant foods is absorbed much more effectively when eaten alongside vitamin C-rich foods like lemon, tomatoes, or amla.",
    tip: "Squeeze fresh lemon over dal, poha, or chana for an easy nutrition upgrade.",
    prompt: "Suggest an iron-rich dal or spinach dish",
  },
  {
    id: "gentle-warm-meals",
    category: "Digestion",
    title: "Warm, simple meals are gentler on sensitive stomachs",
    fact: "Soft, low-spice dishes like khichdi, curd rice, plain oats, and clear vegetable soup require less digestive effort than deep-fried or heavily spiced fare.",
    tip: "When your stomach feels off, give excess chilli, oil, and rich cream a short break.",
    prompt: "Suggest comforting light khichdi or soup",
  },
  {
    id: "post-meal-walk",
    category: "Mindful Eating",
    title: "A short walk after eating aids digestion",
    fact: "A relaxed 10–15 minute stroll after meals gently stimulates gut motility and can help moderate post-meal blood sugar spikes.",
    tip: "Avoid lying down right after dinner — even an easy walk around the room helps.",
    prompt: "Suggest a light dinner that's easy to digest",
  },
  {
    id: "water-rich-foods",
    category: "Hydration",
    title: "Water-rich foods count toward hydration",
    fact: "Cucumbers, watermelon, oranges, tomatoes, clear soups, and buttermilk supply meaningful fluids along with refreshing electrolytes.",
    tip: "Add fresh salad, fruit, or raita on warm days to stay naturally hydrated.",
    prompt: "Suggest a refreshing hydrating meal or salad",
  },
  {
    id: "soluble-fiber",
    category: "Gut Health",
    title: "Soluble fiber works best with enough water",
    fact: "Oats, lentils, apples, and chia seeds form a soft gel with water in the gut to support smoother transit — without fluids, extra fiber can actually feel heavy.",
    tip: "Add fiber gradually and sip plain water alongside lentil or oat dishes.",
    prompt: "Suggest an oats or lentil bowl",
  },
  {
    id: "turmeric-pepper",
    category: "Heart & Wellness",
    title: "Black pepper improves turmeric absorption",
    fact: "Piperine in black pepper substantially boosts how much curcumin your body absorbs from turmeric — a classic kitchen pairing with real nutritional synergy.",
    tip: "A pinch of crushed black pepper pairs naturally with haldi in dal, soups, or warm milk.",
    prompt: "Suggest a comforting soup or dal dish",
  },
  {
    id: "healthy-fats",
    category: "Energy",
    title: "Small amounts of healthy fat unlock vitamins",
    fact: "Vitamins A, D, E, and K are fat-soluble, meaning a modest amount of unsaturated fat from nuts, seeds, or olive and mustard oil helps your body absorb them.",
    tip: "Top bowls, salads, or poha with a light sprinkle of roasted nuts or seeds.",
    prompt: "Suggest a wholesome bowl with veggies and nuts",
  },
  {
    id: "sodium-bloating",
    category: "Digestion",
    title: "Very salty meals cause temporary water retention",
    fact: "High-sodium takeout, pickles, and packaged snacks encourage the body to hold onto extra water, which can show up as puffiness, thirst, or bloating.",
    tip: "Balance a salty meal with plain water and potassium-rich produce like bananas or greens.",
    prompt: "Suggest a light, low-oil home-style meal",
  },
  {
    id: "potassium-balance",
    category: "Heart & Wellness",
    title: "Potassium helps balance sodium levels",
    fact: "Bananas, leafy greens, sweet potatoes, lentils, and coconut water are rich in potassium — a mineral essential for muscles, nerves, and healthy blood pressure.",
    tip: "Swap a salty snack for fruit, coconut water, or unsalted roasted chana occasionally.",
    prompt: "Suggest a wholesome fruit bowl or healthy snack",
  },
  {
    id: "colorful-plate",
    category: "Mindful Eating",
    title: "Colorful veggies deliver wider nutrition",
    fact: "Different natural colors in vegetables and fruits come from distinct plant compounds (phytonutrients) and antioxidants that work best together across a varied diet.",
    tip: "Try getting at least two different veggie or fruit colors in lunch and dinner.",
    prompt: "Suggest a colorful vegetable bowl or salad",
  },
  {
    id: "late-caffeine",
    category: "Energy",
    title: "Late caffeine can quietly reduce sleep quality",
    fact: "Caffeine lingers in the body for several hours, so late-afternoon coffee or strong tea can trim deep restorative sleep even if you fall asleep normally.",
    tip: "Switch to warm herbal tea, turmeric milk, or plain water later in the day.",
    prompt: "Suggest a caffeine-free warm soothing drink",
  },
];

export function HealthFactsPanel({
  onAskGenie,
}: {
  onAskGenie?: (prompt: string) => void;
}) {
  const [index, setIndex] = useState(0);

  // Rotate starting fact daily on client mount without SSR hydration mismatch
  useEffect(() => {
    const now = new Date();
    const daySeed = now.getFullYear() * 366 + now.getMonth() * 31 + now.getDate();
    setIndex(daySeed % HEALTH_FACTS.length);
  }, []);

  const currentFact = HEALTH_FACTS[index];
  const CategoryIcon = CATEGORY_ICONS[currentFact.category];

  function handlePrev() {
    setIndex((prev) => (prev - 1 + HEALTH_FACTS.length) % HEALTH_FACTS.length);
  }

  function handleNext() {
    setIndex((prev) => (prev + 1) % HEALTH_FACTS.length);
  }

  return (
    <div className="flex flex-col h-full health-facts-bg border border-zinc-200/80 dark:border-zinc-800 rounded-2xl overflow-hidden">
      {/* Header */}
      <div className="flex items-center justify-between gap-2 px-5 py-3 border-b border-zinc-100 dark:border-zinc-800/80 shrink-0">
        <div className="flex items-center gap-2 min-w-0">
          <HeartPulse className="w-3.5 h-3.5 text-emerald-600/85 dark:text-emerald-400/85 shrink-0" />
          <h2 className="text-xs font-semibold tracking-wide uppercase text-zinc-700 dark:text-zinc-300 truncate">
            Health Facts
          </h2>
        </div>

        <div className="flex items-center gap-1 shrink-0">
          <span className="text-[11px] text-zinc-400 dark:text-zinc-500 tabular-nums mr-1">
            {index + 1}/{HEALTH_FACTS.length}
          </span>
          <button
            type="button"
            onClick={handlePrev}
            aria-label="Previous health fact"
            title="Previous fact"
            className="p-1 rounded-md text-zinc-500 dark:text-zinc-400 hover:text-zinc-900 dark:hover:text-zinc-100 hover:bg-zinc-100 dark:hover:bg-zinc-800 transition"
          >
            <ChevronLeft className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={handleNext}
            aria-label="Next health fact"
            title="Next fact"
            className="p-1 rounded-md text-zinc-500 dark:text-zinc-400 hover:text-zinc-900 dark:hover:text-zinc-100 hover:bg-zinc-100 dark:hover:bg-zinc-800 transition"
          >
            <ChevronRight className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      {/* Body */}
      <div className="flex-1 overflow-y-auto px-5 py-4 flex flex-col justify-between gap-4">
        <div className="space-y-3">
          <div className="inline-flex items-center gap-1.5 text-[10px] font-medium uppercase tracking-[0.08em] text-zinc-500 dark:text-zinc-400">
            <CategoryIcon className="w-3 h-3 text-emerald-600/80 dark:text-emerald-400/80" />
            <span>{currentFact.category}</span>
          </div>

          <h3 className="text-[15px] font-semibold tracking-tight text-zinc-900 dark:text-zinc-100 leading-snug">
            {currentFact.title}
          </h3>

          <p className="text-[13px] text-zinc-600 dark:text-zinc-400 leading-relaxed">
            {currentFact.fact}
          </p>

          <p className="border-l-2 border-zinc-200 dark:border-zinc-700 pl-3 py-0.5 text-xs text-zinc-500 dark:text-zinc-400 leading-relaxed">
            <span className="font-medium text-zinc-700 dark:text-zinc-300">Tip — </span>
            {currentFact.tip}
          </p>
        </div>

        <div className="flex items-center justify-between gap-2 pt-3 border-t border-zinc-100 dark:border-zinc-800/80">
          <span className="text-[10px] text-zinc-400 dark:text-zinc-500">
            Wellness Info · Not Medical Advice
          </span>
          {onAskGenie && (
            <button
              type="button"
              onClick={() => onAskGenie(currentFact.prompt)}
              className="inline-flex items-center gap-1 text-xs font-semibold px-3 py-1.5 rounded-full bg-twiggy-500 hover:bg-twiggy-600 text-white shadow-sm shadow-twiggy-500/25 ring-1 ring-twiggy-500/20 hover:shadow-md hover:shadow-twiggy-500/30 transition shrink-0"
            >
              Ask Genie
              <ArrowUpRight className="w-3.5 h-3.5" />
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
