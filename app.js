const PROJECT_ID = "ucispwqicbazgdbjdiaf";
const SUPABASE_HOST = `${PROJECT_ID}.supabase.co`;
const SUPABASE_REST = `https://${SUPABASE_HOST}/rest/v1/recipes`;
const SUPABASE_ANON_KEY = "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6InVjaXNwd3FpY2JhemdkYmpkaWFmIiwicm9sZSI6ImFub24iLCJpYXQiOjE3OTg0ODM0MTUsImV4cCI6MjExNDA1OTQxNX0.S6QVvjf61E-zhDyfFSAI6uOO9XKLdelZ6jcsOgH-aV0";

const SUPABASE_HEADERS = {
  apikey: SUPABASE_ANON_KEY,
  Authorization: `Bearer ${SUPABASE_ANON_KEY}`,
};


const MEALDB_DOMAIN = "https://themealdb.com";
const MEALDB_SEARCH = `${MEALDB_DOMAIN}/api/json/v1/1/search.php?s=`;
const CAROUSEL_SIZE = 12;

const EXCLUSION_MAP = {
  vegetarian: ["chicken", "beef", "pork", "bacon", "sausage", "ham", "turkey", "fish", "tuna", "shrimp", "meat", "lamb", "crab", "lobster"],
  vegan: ["chicken", "beef", "pork", "bacon", "sausage", "ham", "turkey", "fish", "tuna", "shrimp", "meat", "milk", "butter", "cheese", "cream", "yogurt", "egg", "honey"],
  "gluten-free": ["flour", "bread", "pasta", "bisquick", "cracker", "wheat", "barley", "rye", "oat", "noodle"],
  milk: ["milk", "butter", "cheese", "cream", "yogurt", "whey", "half-and-half"],
  eggs: ["egg"],
  peanuts: ["peanut"],
  "tree-nuts": ["pecan", "almond", "walnut", "cashew", "hazelnut", "pistachio", "macadamia", "pine nut"],
  wheat: ["wheat", "flour", "bread", "pasta", "cracker", "bisquick"],
  soy: ["soy", "tofu", "edamame", "teriyaki", "miso"],
  fish: ["fish", "salmon", "tuna", "cod", "tilapia", "anchovy", "halibut", "trout"],
  shellfish: ["shrimp", "crab", "lobster", "clam", "mussel", "oyster", "scallop", "prawn"],
  sesame: ["sesame", "tahini"],
};

const DISH_KEYWORDS = [
  "pasta", "spaghetti", "lasagna", "macaroni", "noodle",
  "chicken", "beef", "steak", "pork", "bacon", "salmon", "shrimp", "fish", "tuna", "turkey",
  "soup", "stew", "chili", "curry", "ramen",
  "salad", "sandwich", "burger", "taco", "burrito", "pizza", "rice", "risotto",
  "cake", "chocolate", "cookie", "brownie", "pie", "tart", "pudding", "ice cream", "pancake", "waffle", "muffin", "bread"
];

const photoCache = new Map();
let verifiedFallbackPool = [];
let carouselItems = [];
let isCarouselReady = false;

const searchInput = document.getElementById("searchInput");
const searchBtn = document.getElementById("searchBtn");
const resultsGrid = document.getElementById("resultsGrid");
const statusText = document.getElementById("statusText");
const modal = document.getElementById("recipeModal");
const activeTags = new Set();

function splitItems(rawText) {
  if (!rawText) return [];
  return rawText.split("<extra_id_99>").map((s) => s.trim()).filter(Boolean);
}

function formatRecipeRow(r) {
  return {
    id: r.id,
    title: r.title,
    available_ingredients: r.available_ingredients,
    ingredients: splitItems(r.ingredients),
    directions: splitItems(r.directions),
  };
}

async function loadFallbackPool() {
  if (verifiedFallbackPool.length > 0) return verifiedFallbackPool;
  try {
    const res = await fetch(`${MEALDB_SEARCH}a`);
    const data = await res.json();
    if (data.meals) {
      verifiedFallbackPool = data.meals.map((m) => m.strMealThumb).filter(Boolean);
    }
  } catch (err) {
    console.warn("Could not load fallback pool:", err);
  }
  return verifiedFallbackPool;
}

function extractDishKeyword(title) {
  const lower = title.toLowerCase();
  for (const kw of DISH_KEYWORDS) {
    if (lower.includes(kw)) return kw;
  }
  return "";
}

async function getMatchingPhoto(title, fallbackIndex) {
  await loadFallbackPool();
  const keyword = extractDishKeyword(title);

  if (keyword) {
    if (photoCache.has(keyword)) {
      const cachedList = photoCache.get(keyword);
      return cachedList[fallbackIndex % cachedList.length];
    }

    try {
      const res = await fetch(`${MEALDB_SEARCH}${encodeURIComponent(keyword)}`);
      const data = await res.json();
      if (data.meals && data.meals.length > 0) {
        const urls = data.meals.slice(0, 8).map((m) => m.strMealThumb).filter(Boolean);
        if (urls.length > 0) {
          photoCache.set(keyword, urls);
          return urls[fallbackIndex % urls.length];
        }
      }
    } catch (err) {
      console.warn("Photo lookup failed, using fallback:", err);
    }
  }

  return verifiedFallbackPool[fallbackIndex % verifiedFallbackPool.length] || "";
}

async function fetchRecipes(scrollToResults = false) {
  statusText.textContent = "Finding bites...";
  const params = new URLSearchParams();
  params.append("select", "id,title,available_ingredients,ingredients,directions");
  params.append("limit", "24");

  const q = searchInput.value.trim();
  if (q) {
    params.append("or", `(title.ilike.*${q}*,available_ingredients.ilike.*${q}*)`);
  }

  const excludedTerms = new Set();
  activeTags.forEach((tag) => {
    (EXCLUSION_MAP[tag] || [tag]).forEach((term) => excludedTerms.add(term));
  });

  if (excludedTerms.size > 0) {
    const notFilters = Array.from(excludedTerms).map(
      (term) => `available_ingredients.not.ilike.*${term}*`
    );
    params.append("and", `(${notFilters.join(",")})`);
  }

  try {
    const res = await fetch(`${SUPABASE_REST}?${params.toString()}`, {
      headers: SUPABASE_HEADERS,
    });
    const rows = await res.json();
    const recipes = Array.isArray(rows) ? rows.map(formatRecipeRow) : [];

    renderResults(recipes);
    statusText.textContent = `${recipes.length} recipes found`;

    if (!isCarouselReady && recipes.length) {
      await initFixedCarousel(recipes);
    }
    if (scrollToResults) {
      document.getElementById("resultsSection").scrollIntoView({ behavior: "smooth" });
    }
  } catch (err) {
    statusText.textContent = "Could not load recipes from Supabase.";
    console.error(err);
  }
}

async function initFixedCarousel(recipes) {
  isCarouselReady = true;
  const selected = recipes.slice(0, CAROUSEL_SIZE);

  carouselItems = await Promise.all(
    selected.map(async (recipe, idx) => ({
      recipe,
      photoUrl: await getMatchingPhoto(recipe.title, idx),
    }))
  );

  renderFixedCarousel();
}

function shiftCarouselForward() {
  if (carouselItems.length < 2) return;
  const firstItem = carouselItems.shift();
  carouselItems.push(firstItem);
  renderFixedCarousel();
}

function renderFixedCarousel() {
  const topTrack = document.getElementById("trackTop");
  const bottomTrack = document.getElementById("trackBottom");
  topTrack.innerHTML = "";
  bottomTrack.innerHTML = "";

  const half = Math.ceil(carouselItems.length / 2);
  const topItems = carouselItems.slice(0, half);
  const bottomItems = carouselItems.slice(half);

  [...topItems, ...topItems].forEach(({ recipe, photoUrl }, idx) => {
    topTrack.appendChild(createPhotoCard(photoUrl, recipe, idx));
  });

  [...bottomItems, ...bottomItems].forEach(({ recipe, photoUrl }, idx) => {
    bottomTrack.appendChild(createPhotoCard(photoUrl, recipe, idx + half));
  });
}

function createPhotoCard(photoUrl, recipe, fallbackIndex = 0) {
  const card = document.createElement("div");
  card.className = "photo-card";
  const backupUrl = verifiedFallbackPool[(fallbackIndex + 1) % verifiedFallbackPool.length] || "";

  card.innerHTML = `
    <img src="${photoUrl}" alt="${recipe.title}" loading="lazy" />
    <div class="photo-overlay">
      <span class="dish-label">${recipe.title}</span>
      <span class="cta-badge">Go to this recipe →</span>
    </div>
  `;

  const img = card.querySelector("img");
  img.addEventListener("error", () => {
    if (backupUrl && img.src !== backupUrl) {
      img.src = backupUrl;
    } else {
      card.style.display = "none";
    }
  });

  card.addEventListener("click", () => openRecipeModal(recipe));
  return card;
}

function renderResults(recipes) {
  resultsGrid.innerHTML = "";
  if (!recipes.length) {
    resultsGrid.innerHTML = "<p>No recipes matched those filters. Try toggling off an allergen.</p>";
    return;
  }
  recipes.forEach((recipe) => {
    const card = document.createElement("div");
    card.className = "recipe-card";
    card.innerHTML = `
      <div>
        <h4>${recipe.title}</h4>
        <p>${recipe.available_ingredients}</p>
      </div>
      <button>View Recipe →</button>
    `;
    card.querySelector("button").addEventListener("click", () => openRecipeModal(recipe));
    resultsGrid.appendChild(card);
  });
}

function openRecipeModal(recipe) {
  document.getElementById("modalTitle").textContent = recipe.title;
  document.getElementById("modalAvail").textContent = `Key ingredients: ${recipe.available_ingredients}`;
  document.getElementById("modalIngredients").innerHTML = recipe.ingredients.map((i) => `<li>${i}</li>`).join("");
  document.getElementById("modalDirections").innerHTML = recipe.directions.map((d) => `<li>${d}</li>`).join("");
  modal.showModal();
}

// Toggle dietary & allergen pills (+ -> ✓)
document.querySelectorAll(".filter-tag").forEach((btn) => {
  btn.addEventListener("click", () => {
    const tag = btn.dataset.tag;
    if (activeTags.has(tag)) {
      activeTags.delete(tag);
      btn.classList.remove("active");
      btn.querySelector("span").textContent = "+";
    } else {
      activeTags.add(tag);
      btn.classList.add("active");
      btn.querySelector("span").textContent = "✓";
    }
    fetchRecipes(false);
  });
});

// Mood buttons
document.querySelectorAll(".mood-chip").forEach((chip) => {
  chip.addEventListener("click", () => {
    searchInput.value = chip.dataset.query;
    fetchRecipes(true);
  });
});

// Surprise me button
document.getElementById("surpriseBtn").addEventListener("click", async () => {
  try {
    const randomOffset = Math.floor(Math.random() * 5000);
    const res = await fetch(
      `${SUPABASE_REST}?select=id,title,available_ingredients,ingredients,directions&limit=1&offset=${randomOffset}`,
      { headers: SUPABASE_HEADERS }
    );
    const rows = await res.json();
    if (rows && rows[0]) {
      openRecipeModal(formatRecipeRow(rows[0]));
    }
  } catch (err) {
    console.error(err);
  }
});

// Pause & Next photos carousel controls
const carouselWrapper = document.getElementById("carouselWrapper");
const pauseBtn = document.getElementById("pauseCarouselBtn");
pauseBtn.addEventListener("click", () => {
  const paused = carouselWrapper.classList.toggle("paused");
  pauseBtn.textContent = paused ? "▶" : "❚❚";
});

document.getElementById("nextPhotosBtn").addEventListener("click", shiftCarouselForward);

searchBtn.addEventListener("click", () => fetchRecipes(true));
searchInput.addEventListener("keydown", (e) => { if (e.key === "Enter") fetchRecipes(true); });
document.getElementById("closeModal").addEventListener("click", () => modal.close());

fetchRecipes(false);
