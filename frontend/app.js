const API_BASE = "http://localhost:8000";
const MEALDB_DOMAIN = "https://www.themealdb.com";
const MEALDB_SEARCH = `${MEALDB_DOMAIN}/api/json/v1/1/search.php?s=`;

const CAROUSEL_SIZE = 12; // Fixed total number of photos (6 top row, 6 bottom row)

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

// Fetch a pool of 100% real, verified image URLs from TheMealDB on startup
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
  if (searchInput.value.trim()) params.append("q", searchInput.value.trim());
  activeTags.forEach((tag) => params.append("exclude_tags", tag));

  try {
    const res = await fetch(`${API_BASE}/api/recipes?${params.toString()}`);
    const data = await res.json();
    renderResults(data.results);
    statusText.textContent = `${data.count} recipes found`;

    if (!isCarouselReady && data.results.length) {
      await initFixedCarousel(data.results);
    }
    if (scrollToResults) {
      document.getElementById("resultsSection").scrollIntoView({ behavior: "smooth" });
    }
  } catch (err) {
    statusText.textContent = "Backend offline — run uvicorn main:app --reload";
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

  // Duplicate each row twice for seamless infinite scrolling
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
    const res = await fetch(`${API_BASE}/api/random`);
    const recipe = await res.json();
    if (recipe.title) openRecipeModal(recipe);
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
