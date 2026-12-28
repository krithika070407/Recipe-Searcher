import os
from pathlib import Path
from typing import List
from fastapi import FastAPI, Query
from fastapi.middleware.cors import CORSMiddleware
from psycopg_pool import ConnectionPool
from dotenv import load_dotenv

load_dotenv(Path(__file__).with_name(".env"))
db_url = os.getenv("DATABASE_URL")

app = FastAPI(title="Find Your Food API")

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_methods=["*"],
    allow_headers=["*"],
)

pool = ConnectionPool(conninfo=db_url, min_size=1, max_size=5)

EXCLUSION_MAP = {
    # Dietary restrictions
    "vegetarian": ["chicken", "beef", "pork", "bacon", "sausage", "ham", "turkey", "fish", "tuna", "shrimp", "meat", "lamb", "crab", "lobster"],
    "vegan": ["chicken", "beef", "pork", "bacon", "sausage", "ham", "turkey", "fish", "tuna", "shrimp", "meat", "milk", "butter", "cheese", "cream", "yogurt", "egg", "honey"],
    "gluten-free": ["flour", "bread", "pasta", "bisquick", "cracker", "wheat", "barley", "rye", "oat", "noodle"],
    # Allergens
    "milk": ["milk", "butter", "cheese", "cream", "yogurt", "whey", "half-and-half"],
    "eggs": ["egg"],
    "peanuts": ["peanut"],
    "tree-nuts": ["pecan", "almond", "walnut", "cashew", "hazelnut", "pistachio", "macadamia", "pine nut"],
    "wheat": ["wheat", "flour", "bread", "pasta", "cracker", "bisquick"],
    "soy": ["soy", "tofu", "edamame", "teriyaki", "miso"],
    "fish": ["fish", "salmon", "tuna", "cod", "tilapia", "anchovy", "halibut", "trout"],
    "shellfish": ["shrimp", "crab", "lobster", "clam", "mussel", "oyster", "scallop", "prawn"],
    "sesame": ["sesame", "tahini"],
}

def split_items(raw_text: str) -> List[str]:
    if not raw_text:
        return []
    return [item.strip() for item in raw_text.split("<extra_id_99>") if item.strip()]

def format_row(r):
    return {
        "id": r[0],
        "title": r[1],
        "available_ingredients": r[2],
        "ingredients": split_items(r[3]),
        "directions": split_items(r[4]),
    }

@app.get("/api/recipes")
def search_recipes(
    q: str = "",
    exclude_tags: List[str] = Query(default=[]),
    limit: int = 24,
):
    conditions = []
    params = []

    if q.strip():
        conditions.append("(title ILIKE %s OR available_ingredients ILIKE %s)")
        params.extend([f"%{q.strip()}%", f"%{q.strip()}%"])

    excluded_terms = []
    for tag in exclude_tags:
        excluded_terms.extend(EXCLUSION_MAP.get(tag.lower(), [tag.lower()]))

    for term in set(excluded_terms):
        conditions.append("available_ingredients NOT ILIKE %s")
        params.append(f"%{term}%")

    where_clause = f"WHERE {' AND '.join(conditions)}" if conditions else ""
    sql = f"""
        SELECT id, title, available_ingredients, ingredients, directions
        FROM recipes
        {where_clause}
        LIMIT %s
    """
    params.append(limit)

    with pool.connection() as conn:
        with conn.cursor() as cur:
            cur.execute(sql, params)
            rows = cur.fetchall()

    results = [format_row(r) for r in rows]
    return {"count": len(results), "results": results}

@app.get("/api/random")
def random_recipe():
    sql = """
        SELECT id, title, available_ingredients, ingredients, directions
        FROM recipes
        TABLESAMPLE SYSTEM (1)
        LIMIT 1
    """
    with pool.connection() as conn:
        with conn.cursor() as cur:
            cur.execute(sql)
            row = cur.fetchone()
            if not row:
                cur.execute("SELECT id, title, available_ingredients, ingredients, directions FROM recipes LIMIT 1")
                row = cur.fetchone()
    return format_row(row) if row else {}
