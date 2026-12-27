import argparse
import os
from pathlib import Path

os.environ["HF_HUB_DISABLE_SYMLINKS_WARNING"] = "1"

from datasets import load_dataset

DATA_DIR = Path("data")
OUTPUT_FILE = DATA_DIR / "full_dataset.csv"


def main():
    parser = argparse.ArgumentParser(description="Download the RecipeNLG dataset.")
    parser.add_argument(
        "--limit",
        type=int,
        default=None,
        help="Optional row limit for faster local testing (e.g. --limit 50000)",
    )
    args = parser.parse_args()

    DATA_DIR.mkdir(parents=True, exist_ok=True)

    if OUTPUT_FILE.exists():
        print(f"Dataset already exists at {OUTPUT_FILE}")
        return

    print("Downloading RecipeNLG from Hugging Face (Schmitz005/recipe_nlg_dataset)...")
    split = f"train[:{args.limit}]" if args.limit else "train"
    dataset = load_dataset("EmTpro01/recipe-nlg-50k", split=split)

    print(f"Saving {len(dataset):,} recipes to {OUTPUT_FILE}...")
    dataset.to_csv(str(OUTPUT_FILE), index=False)
    print("Done!")


if __name__ == "__main__":
    main()
