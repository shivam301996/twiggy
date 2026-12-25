"""Time-of-day & Open-Meteo weather-aware food suggestions (Bonus feature)."""
from __future__ import annotations

from datetime import datetime, timedelta, timezone
from typing import Any

import httpx

IST = timezone(timedelta(hours=5, minutes=30))

WEATHER_CODE_LABELS = {
    0: "Clear",
    1: "Mostly clear",
    2: "Partly cloudy",
    3: "Overcast",
    45: "Foggy",
    51: "Light drizzle",
    53: "Drizzle",
    61: "Light rain",
    63: "Rainy",
    65: "Heavy rain",
    80: "Showers",
    95: "Thunderstorm",
}


async def fetch_current_weather(lat: float, lng: float) -> dict[str, Any]:
    url = (
        f"https://api.open-meteo.com/v1/forecast"
        f"?latitude={lat}&longitude={lng}&current=temperature_2m,weather_code"
    )
    try:
        async with httpx.AsyncClient(timeout=3.5) as client:
            resp = await client.get(url)
            resp.raise_for_status()
            cur = resp.json().get("current") or {}
            temp = cur.get("temperature_2m")
            code = int(cur.get("weather_code", 0) or 0)
            return {
                "temperature_c": round(float(temp), 1) if temp is not None else 26.0,
                "weather_code": code,
                "condition": WEATHER_CODE_LABELS.get(code, "Pleasant"),
                "source": "open-meteo",
            }
    except Exception:
        return {
            "temperature_c": 26.0,
            "weather_code": 2,
            "condition": "Pleasant",
            "source": "fallback",
        }


def build_suggestions(city: str, diet: str, weather: dict[str, Any], now: datetime | None = None) -> dict[str, Any]:
    ts = (now or datetime.now(IST)).astimezone(IST)
    hour = ts.hour
    temp = float(weather.get("temperature_c", 26.0))
    code = int(weather.get("weather_code", 0))
    is_rainy = code >= 51

    if 5 <= hour < 11:
        period = "Breakfast"
        greeting = f"Good morning in {city}! Start fresh."
        prompts = [
            "Quick South Indian breakfast under ₹250",
            "Light healthy breakfast arriving fast",
            "Subah ke liye garam idli ya dosa bhejo",
        ]
    elif 11 <= hour < 16:
        period = "Lunch"
        greeting = f"Lunchtime in {city}!"
        prompts = [
            f"A hearty {diet} lunch under ₹350 under 35 mins",
            "Something spicy for lunch under ₹300",
            "Kuch light aur tasty lunch dikhao",
        ]
    elif 16 <= hour < 19:
        period = "Evening Snacks"
        greeting = f"Evening craving hour in {city}!"
        prompts = [
            "Crispy street food snack under ₹200",
            "A sweet dessert under ₹150",
            "Shaam ke liye chatpata snack bhejo",
        ]
    else:
        period = "Dinner" if hour >= 19 else "Late Night"
        greeting = f"{period} cravings in {city}!"
        prompts = [
            f"Spicy {diet} dinner under ₹350",
            "Best rated biryani nearby",
            "Raat ke liye comforting dinner suggest karo",
        ]

    if is_rainy:
        greeting = f"Rainy vibes ({temp}°C) in {city}! Perfect for hot & spicy bites."
        prompts.insert(0, "Hot spicy comfort food under ₹300 (rainy day!)")
    elif temp >= 32:
        greeting = f"Warm {temp}°C in {city} — keep it light and refreshing!"
        prompts.insert(0, "Cool light salad or dessert under ₹250")

    return {
        "city": city,
        "time_period": period,
        "ist_hour": hour,
        "weather": weather,
        "greeting": greeting,
        "quick_prompts": prompts[:4],
    }
