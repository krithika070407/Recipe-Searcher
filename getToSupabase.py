import os
import psycopg
from dotenv import load_dotenv

load_dotenv()
db_url = os.getenv("DATABASE_URL")
csv_path = "data/full_dataset.csv"

with psycopg.connect(db_url) as conn:
    with conn.cursor() as cur:
        with open(csv_path, "r", encoding="utf-8") as f:
            copy_sql = """
            COPY recipes (available_ingredients, title, ingredients, directions)
            FROM STDIN WITH (FORMAT CSV, HEADER TRUE)
            """
            with cur.copy(copy_sql) as copy:
                while data := f.read(65536):
                    copy.write(data)
    conn.commit()

print("Upload complete!")
