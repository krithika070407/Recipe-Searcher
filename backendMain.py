import os
from pathlib import Path
from typing import List
from fastapi import FastAPI, Query
from fastapi.middleware.cors import CORSMiddleware
from psycopg_pool import ConnectionPool
from dotenv import load_dotenv

load_dotenv(Path(__file__).with_name(".env"))
db_url = os.getenv("DATABASE_URL")

app = FastAPI(title="Recipe Searcher API")

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_methods=["*"],
    allow_headers=["*"],
)

pool = ConnectionPool(conninfo=db_url, min_size=1, max_size=5)

# Map dietary restriction tags to ingredients that must NOT appear
DIET_EXCLUSIONS = {
    "dairy-free": ["milk", "butter", "cheese", "cream", "yogurt", "whey"],
    "nut-free": ["peanut", "pecan", "almond", "walnut", "cashew", "hazelnut", "pistachio", "nut"],
    "egg-free": ["egg"],
    "gluten-free": ["flour", "bread", "pasta", "bisquick", "cracker", "wheat", "barley", "rye", "oat"],
    "vegetarian": ["chicken", "beef", "pork", "bacon", "sausage", "ham", "turkey", "fish", "tuna", "shrimp", "meat"],
}

def split_items(raw_text: str) -> List[str]:
    if not raw_text:
        return []
    return [item.strip() for item in raw_text.split("<extra_id_99>") if item.strip()]

@app.get("/api/recipes")
def search_recipes(
    q: str = "",
    include: str = "",
    diets: List[str] = Query(default=[]),
    exclude: str = "",
    limit: int = 24,
):
    conditions = []
    params = []

    # 1. Search by recipe title
    if q.strip():
        conditions.append("title ILIKE %s")
        params.append(f"%{q.strip()}%")

    # 2. Must include specific ingredients (comma-separated)
    for item in [i.strip() for i in include.split(",") if i.strip()]:
        conditions.append("available_ingredients ILIKE %s")
        params.append(f"%{item}%")

    # 3. Collect all excluded terms from dietary presets + custom exclusions
    excluded_terms = [e.strip() for e in exclude.split(",") if e.strip()]
    for diet in diets:
        excluded_terms.extend(DIET_EXCLUSIONS.get(diet.lower(), []))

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

    results = [
        {
            "id": r[0],
            "title": r[1],
            "available_ingredients": r[2],
            "ingredients": split_items(r[3]),
            "directions": split_items(r[4]),
        }
        for r in rows
    ]
    return {"count": len(results), "results": results}
