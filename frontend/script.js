const API_BASE = "http://127.0.0.1:5501/api";
let chart = null;
let currentChartType = 'candlestick';
let chartSeries = []; // Store data for toggling
let currentSymbol = "";

/**
 * Global helper for API calls with built-in Auth and 401 handling
 */
async function apiFetch(endpoint, options = {}) {
  const token = localStorage.getItem("token");

  // Prepare headers
  const headers = {
    "Content-Type": "application/json",
    ...(options.headers || {})
  };

  if (token) {
    headers["Authorization"] = `Bearer ${token}`;
  }

  const response = await fetch(endpoint.startsWith('http') ? endpoint : `${API_BASE}${endpoint}`, {
    ...options,
    headers
  });

  if (response.status === 401 && !endpoint.includes("/auth/login")) {
    console.warn("Unauthorized! Redirecting to login...");
    logout();
    return null;
  }

  return response;
}

/**
 * Helper to determine currency symbol based on stock identifier
 */
function getCurrencySymbol(symbol) {
  if (!symbol) return "₹";
  const sym = symbol.toUpperCase();
  // Standard Indian suffixes for NSE and BSE
  if (sym.endsWith(".NS") || sym.endsWith(".BO")) return "₹";
  // Fallback to $ for international markets (Nasdaq, NYSE, etc)
  return "$";
}

/* ---------- SOUND MANAGER ---------- */
// Only notification alert sound is enabled; all other UI sounds are disabled.
class SoundManager {
  constructor() {
    this.sounds = {
      chime: new Audio('https://assets.mixkit.co/active_storage/sfx/2012/2012-preview.mp3') // Notification alert only
    };
    this.sounds.chime.volume = 0.4;
  }

  play(soundName) {
    // Only 'chime' (notification alert) is allowed
    if (soundName === 'chime' && this.sounds.chime) {
      this.sounds.chime.currentTime = 0;
      this.sounds.chime.play().catch(e => console.log("Sound play blocked by browser policy"));
    }
    // All other sounds (click, hover, clink, etc.) are silently ignored
  }
}

const sounds = new SoundManager();

const ALL_TICKERS = [
  "AAPL", "MSFT", "GOOGL", "AMZN", "META", "TSLA", "NVDA", "NFLX", "AMD", "PYPL",
  "RELIANCE.NS", "TCS.NS", "HDFCBANK.NS", "INFY.NS", "ICICIBANK.NS", "BHARTIARTL.NS", "SBIN.NS", "LICI.NS", "ITC.NS", "HINDUNILVR.NS",
  "TATAMOTORS.NS", "BAJFINANCE.NS", "KOTAKBANK.NS", "LT.NS", "AXISBANK.NS", "ASIANPAINT.NS"
];

function initSearchAutocomplete() {
  const searchInput = document.getElementById("global-search");
  if (!searchInput) return;

  // Create results container
  const resultsDiv = document.createElement("div");
  resultsDiv.id = "search-results";
  resultsDiv.className = "search-autocomplete-results";
  searchInput.parentNode.appendChild(resultsDiv);

  searchInput.addEventListener("input", (e) => {
    const val = e.target.value.trim().toUpperCase();
    resultsDiv.innerHTML = "";

    if (val.length < 1) {
      resultsDiv.style.display = "none";
      return;
    }

    const matches = ALL_TICKERS.filter(t => t.includes(val)).slice(0, 8);
    if (matches.length > 0) {
      matches.forEach(m => {
        const item = document.createElement("div");
        item.className = "autocomplete-item";
        item.innerHTML = `
          <span style="font-size: 1.1rem; opacity: 0.8;">🔍</span>
          <div style="display: flex; flex-direction: column;">
            <span style="font-weight: 700; color: #fff;">${m}</span>
            <span style="font-size: 0.75rem; color: var(--text-muted);">View details</span>
          </div>
        `;
        item.onclick = () => {
          searchInput.value = m;
          resultsDiv.style.display = "none";
          // Redirect to dashboard with symbol
          window.location.href = `dashboard.html?symbol=${m}`;
        };
        resultsDiv.appendChild(item);
      });
      resultsDiv.style.display = "block";
    } else if (val.length > 0) {
      resultsDiv.innerHTML = `<div class="autocomplete-item" style="cursor: default; opacity: 0.6; justify-content: center;">No matches found</div>`;
      resultsDiv.style.display = "block";
    } else {
      resultsDiv.style.display = "none";
    }
  });

  // Close on click outside
  document.addEventListener("click", (e) => {
    if (e.target !== searchInput) resultsDiv.style.display = "none";
  });
}

async function loadMorningBrief() {
  const briefPanel = document.getElementById("morning-brief");
  const briefBody = document.getElementById("brief-body");
  if (!briefPanel || !briefBody) return;

  try {
    const res = await apiFetch("/reports/morning-brief");
    if (!res || !res.ok) return;

    const data = await res.json();

    document.getElementById("brief-user-name").textContent = data.user_name;
    document.getElementById("brief-date").textContent = data.date;

    let html = `
      <p class="brief-summary">
        Your portfolio is <strong>${data.portfolio_status}</strong> today with a P/L of 
        <span class="${data.total_pnl >= 0 ? 'text-success' : 'text-danger'}">
          ${data.total_pnl >= 0 ? '+' : ''}₹${Math.abs(data.total_pnl).toFixed(2)}
        </span>.
        The market sentiment is currently <strong>${data.market_trend}</strong>.
      </p>
    `;

    if (data.top_performer || data.worst_performer) {
      html += `<div class="brief-performers">`;
      if (data.top_performer) {
        html += `
          <div class="performer-chip top">
            <span class="chip-label">Top Performer</span>
            <span class="chip-symbol">${data.top_performer.symbol}</span>
            <span class="chip-value text-success">+₹${data.top_performer.pl.toFixed(2)}</span>
          </div>
        `;
      }
      if (data.worst_performer) {
        html += `
          <div class="performer-chip worst">
            <span class="chip-label">Worst Performer</span>
            <span class="chip-symbol">${data.worst_performer.symbol}</span>
            <span class="chip-value text-danger">-₹${Math.abs(data.worst_performer.pl).toFixed(2)}</span>
          </div>
        `;
      }
      html += `</div>`;
    }

    if (data.market_news && data.market_news.length > 0) {
      html += `
        <div class="brief-news-mini">
          <h4>🔥 Top Market News</h4>
          <ul>
            ${data.market_news.map(n => `
              <li><a href="${n.link}" target="_blank">${n.title}</a> <span class="publisher">• ${n.publisher}</span></li>
            `).join('')}
          </ul>
        </div>
      `;
    }

    briefBody.innerHTML = html;
    briefPanel.style.display = "block";

  } catch (e) {
    console.error("Morning Brief Error:", e);
  }
}

/* ---------- ONBOARDING MANAGER ---------- */
class OnboardingManager {
  constructor() {
    this.steps = [
      { element: ".ds-logo", title: "Welcome!", text: "This is your Stock Intelligence hub. Let's take a quick tour." },
      { element: "#global-search", title: "Global Search", text: "Find any stock ticker instantly with our AI-powered search." },
      { element: "#nav-dashboard-link", title: "AI Dashboard", text: "View real-time charts and deep-learning price predictions." },
      { element: "#nav-trade-link", title: "Virtual Trading", text: "Practice trading with virtual cash before hitting the real market." },
      { element: "#nav-portfolio-link", title: "Portfolio", text: "Track your holdings, P&L, and diversification in one place." }
    ];
    this.currentStep = 0;
  }

  start() {
    this.currentStep = 0;
    this.showStep();
    // No sound on onboarding start
  }

  showStep() {
    const step = this.steps[this.currentStep];
    const el = document.querySelector(step.element);
    if (!el) { this.next(); return; }

    const overlay = document.createElement("div");
    overlay.className = "onboarding-overlay";
    overlay.innerHTML = `
      <div class="onboarding-card page-fade-in">
        <h3>${step.title}</h3>
        <p>${step.text}</p>
        <div class="onboarding-controls">
          <button onclick="onboarding.next()">${this.currentStep === this.steps.length - 1 ? 'Finish' : 'Next'}</button>
          <button onclick="onboarding.stop()" class="skip">Skip</button>
        </div>
      </div>
    `;
    document.body.appendChild(overlay);

    const rect = el.getBoundingClientRect();
    const card = overlay.querySelector(".onboarding-card");
    card.style.top = `${rect.bottom + 15}px`;
    card.style.left = `${rect.left}px`;

    el.classList.add("onboarding-highlight");
  }

  next() {
    this.stop();
    this.currentStep++;
    if (this.currentStep < this.steps.length) {
      this.showStep();
      // No sound on onboarding next step
    }
  }

  stop() {
    const overlay = document.querySelector(".onboarding-overlay");
    if (overlay) overlay.remove();
    document.querySelectorAll(".onboarding-highlight").forEach(el => el.classList.remove("onboarding-highlight"));
  }
}

const onboarding = new OnboardingManager();
window.onboarding = onboarding;

function initOnboarding() {
  const userEmail = localStorage.getItem("user_email") || "guest";
  const tourKey = `has_seen_tour_${userEmail}`;
  const hasSeenTour = localStorage.getItem(tourKey);

  if (!hasSeenTour && window.location.pathname.includes("dashboard.html")) {
    // Wait a bit for the page to settle
    setTimeout(() => {
      if (confirm("Welcome! Would you like a quick tour of the new AI features?")) {
        onboarding.start();
      }
      localStorage.setItem(tourKey, "true");
    }, 2000);
  }
}

/* ---------- TOOLTIP/GLOSSARY LOGIC ---------- */
function initTooltips() {
  const tooltips = {
    "RSI": "Relative Strength Index: A momentum indicator that measures the magnitude of recent price changes to evaluate overbought or oversold conditions.",
    "LSTM": "Long Short-Term Memory: A type of recurrent neural network (RNN) capable of learning long-term dependencies, used here for price prediction.",
    "P/E Ratio": "Price-to-Earnings Ratio: The ratio for valuing a company that measures its current share price relative to its per-share earnings.",
    "MACD": "Moving Average Convergence Divergence: A trend-following momentum indicator that shows the relationship between two moving averages of a security’s price."
  };

  document.querySelectorAll("[data-glossary]").forEach(el => {
    const term = el.getAttribute("data-glossary");
    let text = tooltips[term];
    if (!text) {
      // If the term is not a key in the dictionary, assume the term itself is the raw text to display.
      text = term;
    }
    if (!text || text.trim() === "") return;

    el.addEventListener("mouseenter", (e) => {
      const tip = document.createElement("div");
      tip.className = "glossary-tooltip page-fade-in";

      // If text contains a colon, make the first part bold
      if (text.includes(":")) {
        const parts = text.split(":");
        tip.innerHTML = `<strong>${parts[0]}</strong>:${parts.slice(1).join(":")}`;
      } else {
        tip.textContent = text;
      }

      document.body.appendChild(tip);

      const rect = el.getBoundingClientRect();
      // Ensure tooltip doesn't overlap the cursor by offsetting it up
      tip.style.top = `${rect.top - tip.offsetHeight - 14}px`;

      // Center the tooltip horizontally above the element
      const leftPos = rect.left + (rect.width / 2) - (tip.offsetWidth / 2);
      tip.style.left = `${Math.max(10, Math.min(window.innerWidth - tip.offsetWidth - 10, leftPos))}px`;

      // No hover sound
    });

    el.addEventListener("mouseleave", () => {
      document.querySelectorAll(".glossary-tooltip").forEach(t => t.remove());
    });
  });
}

/* ---------- POPUP UTILS ---------- */
function showPopup(message, onClose) {
  let overlay = document.getElementById("popup-overlay");
  let box = document.getElementById("popup-box");
  let text = document.getElementById("popup-text");
  let btn = document.getElementById("popup-ok");

  if (!overlay || !box || !text || !btn) {
    // If modal elements missing, fallback
    alert(message);
    if (onClose) onClose();
    return;
  }

  text.textContent = message;
  overlay.style.display = "flex";

  function closeHandler() {
    overlay.style.display = "none";
    btn.removeEventListener("click", closeHandler);
    if (onClose) onClose();
  }

  btn.addEventListener("click", closeHandler);
  btn.addEventListener("click", closeHandler);
}

/* ---------- MOBILE MENU ---------- */
function toggleMobileMenu() {
  const mobileMenu = document.querySelector(".ds-navbar-mobile");
  if (mobileMenu) {
    mobileMenu.classList.toggle("show");
  }
}

// Initialize Mobile Menu
document.addEventListener("DOMContentLoaded", () => {
  const toggleBtn = document.querySelector(".ds-navbar-toggle");
  if (toggleBtn) {
    toggleBtn.addEventListener("click", toggleMobileMenu);
  }

  // Load Ticker Data
  loadTickerData();
  // Refresh ticker every 60 seconds
  setInterval(loadTickerData, 60000);
});

/* ---------- TICKER LOGIC ---------- */
async function loadTickerData() {
  const tickerContainer = document.getElementById("ticker-content");
  if (!tickerContainer) return;

  try {
    const res = await apiFetch("/market/ticker");
    if (!res) return;

    if (!res.ok) throw new Error("Failed to fetch ticker");

    const data = await res.json();
    if (!data || data.length === 0) return;

    // Build HTML for ticker items
    let tickerItemsHtml = "";
    data.forEach(item => {
      let valDisplay = item.value.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
      let colorClass = "";
      let changeDisplay = "";
      const isIndex = item.label.includes("SENSEX") || item.label.includes("NIFTY");

      if (item.change > 0) {
        colorClass = "up";
        changeDisplay = ` <span class="change-pct">(▲ ${item.pct.toFixed(2)}%)</span>`;
      } else if (item.change < 0) {
        colorClass = "down";
        changeDisplay = ` <span class="change-pct">(▼ ${Math.abs(item.pct).toFixed(2)}%)</span>`;
      } else if (isIndex) {
        // Always show pct for indices even if 0
        colorClass = "neutral";
        changeDisplay = ` <span class="change-pct">(0.00%)</span>`;
      }

      tickerItemsHtml += `
        <div class="ticker-item">
          <span class="ticker-label">${item.label}</span> 
          <span class="ticker-value ${colorClass}">
             ${item.currency} ${valDisplay}${changeDisplay}
          </span>
          <span class="ticker-sep">|</span>
        </div>
      `;
    });

    // To create a seamless loop with CSS animation, we duplicate the contents
    // and wrap them in a single flex container to prevent multi-line wrapping.
    // Default duration for home ticker is 40s (as per CSS class).
    tickerContainer.innerHTML = `
      <div class="ticker-anim-container">
        <div class="ticker">
          ${tickerItemsHtml}
          ${tickerItemsHtml}
        </div>
      </div>
    `;

  } catch (e) {
    console.error("Ticker Error:", e);
  }
}

/* ---------- NAVBAR & AUTH STATE ---------- */
function setSymbol(symbol) {
  const input = document.getElementById("global-search");
  if (input) {
    input.value = symbol;
    // Trigger search logic if standard search button exists or just loadHistory directly?
    // Let's assume dashboard has specific input.
    // If we are on dashboard, we might need to populate that input instead?
    // checking page:
    const dashInput = document.getElementById("symbol");
    if (dashInput) {
      dashInput.value = symbol;
      loadHistory();
    } else {
      // We might be on home page or elsewhere
      window.location.href = `dashboard.html?symbol=${symbol}`;
    }
  }
}

function updateNavbar() {
  const token = localStorage.getItem("token");
  const userEmail = localStorage.getItem("user_email") || "User";

  const navGuest = document.getElementById("nav-guest");
  const navUser = document.getElementById("nav-user");
  const navGuestMobile = document.getElementById("nav-guest-mobile");
  const navUserMobile = document.getElementById("nav-user-mobile");

  const nameDisplay = document.getElementById("user-name-display");
  const nameDisplayMobile = document.getElementById("user-name-display-mobile");

  const logoutBtn = document.getElementById("logout-btn-nav");
  const logoutBtnMobile = document.getElementById("logout-btn-nav-mobile");

  if (navGuest && navUser) {
    if (token) {
      navGuest.style.display = "none";
      navUser.style.display = "flex";

      if (navGuestMobile) navGuestMobile.style.display = "none";
      if (navUserMobile) navUserMobile.style.display = "flex";

      if (nameDisplay) {
        const displayEmail = userEmail.length > 18 ? userEmail.substring(0, 15) + "..." : userEmail;
        nameDisplay.textContent = `Logged in as: ${displayEmail}`;
        nameDisplay.title = userEmail; // Show full email on hover
      }
      if (nameDisplayMobile) {
        const displayEmailMobile = userEmail.length > 18 ? userEmail.substring(0, 15) + "..." : userEmail;
        nameDisplayMobile.textContent = `Logged in as: ${displayEmailMobile}`;
      }

      if (logoutBtn) {
        const newBtn = logoutBtn.cloneNode(true);
        logoutBtn.parentNode.replaceChild(newBtn, logoutBtn);
        newBtn.addEventListener("click", logout);
      }

      if (logoutBtnMobile) {
        const newBtnMobile = logoutBtnMobile.cloneNode(true);
        logoutBtnMobile.parentNode.replaceChild(newBtnMobile, logoutBtnMobile);
        newBtnMobile.addEventListener("click", logout);
      }

      // Admin Link Logic
      const role = localStorage.getItem("user_role");
      const adminLink = document.getElementById("nav-admin-link");
      const adminLinkMobile = document.getElementById("nav-admin-link-mobile");

      const dashboardLink = document.getElementById("nav-dashboard-link");
      const dashboardLinkMobile = document.getElementById("nav-dashboard-link-mobile");

      const portfolioLink = document.getElementById("nav-portfolio-link");
      const portfolioLinkMobile = document.getElementById("nav-portfolio-link-mobile");

      const tradeLink = document.getElementById("nav-trade-link");
      const tradeLinkMobile = document.getElementById("nav-trade-link-mobile");

      if (adminLink) adminLink.style.display = (role === 'admin') ? 'block' : 'none';
      if (adminLinkMobile) adminLinkMobile.style.display = (role === 'admin') ? 'block' : 'none';

      // Hide User Links for Admin
      const isUser = (role !== 'admin');
      if (dashboardLink) dashboardLink.style.display = isUser ? 'block' : 'none';
      if (dashboardLinkMobile) dashboardLinkMobile.style.display = isUser ? 'block' : 'none';

      if (portfolioLink) portfolioLink.style.display = isUser ? 'block' : 'none';
      if (portfolioLinkMobile) portfolioLinkMobile.style.display = isUser ? 'block' : 'none';

      if (tradeLink) tradeLink.style.display = isUser ? 'block' : 'none';
      if (tradeLinkMobile) tradeLinkMobile.style.display = isUser ? 'block' : 'none';


      // Home Page Hero Buttons Logic
      const heroGuest = document.getElementById("hero-guest-btns");
      const heroUser = document.getElementById("hero-user-btns");
      if (heroGuest && heroUser) {
        heroGuest.style.display = "none";
        heroUser.style.display = "block";
      }

    } else {
      navGuest.style.display = "flex";
      navUser.style.display = "none";

      if (navGuestMobile) navGuestMobile.style.display = "flex";
      if (navUserMobile) navUserMobile.style.display = "none";

      // Home Page Hero Buttons Logic
      const heroGuest = document.getElementById("hero-guest-btns");
      const heroUser = document.getElementById("hero-user-btns");
      if (heroGuest && heroUser) {
        heroGuest.style.display = "block";
        heroUser.style.display = "none";
      }
    }
  }
}

function requireAuth() {
  const token = localStorage.getItem("token");
  if (!token) {
    window.location.href = "login.html";
    return null;
  }
  return token;
}

function logout() {
  localStorage.removeItem("token");
  localStorage.removeItem("user_email");
  localStorage.removeItem("user_name");
  localStorage.removeItem("user_role");
  window.location.href = "index.html";
}

/* ---------- LOGIN ---------- */
async function login() {
  const emailVal = document.getElementById("email").value.trim();
  const passVal = document.getElementById("password").value;

  const msg = document.getElementById("msg");
  if (msg) {
    msg.textContent = "";
    msg.className = "message";
  }

  if (!emailVal || !passVal) {
    if (msg) {
      msg.textContent = "Please enter email and password";
      msg.className = "message error";
    }
    return;
  }

  const body = { email: emailVal, password: passVal };

  try {
    const res = await apiFetch("/auth/login", {
      method: "POST",
      body: JSON.stringify(body),
    });

    if (!res) return; // 401 handled in apiFetch

    const data = await res.json();

    if (res.ok) {
      localStorage.setItem("token", data.access_token);
      localStorage.setItem("user_email", data.user.email);
      localStorage.setItem("user_name", data.user.name);
      if (data.user.role) {
        localStorage.setItem("user_role", data.user.role);
      }

      const target = data.user.role === "admin" ? "admin.html" : "index.html";

      showPopup("Login successful. Redirecting...", () => {
        window.location.href = target;
      });

      // Backup redirect
      setTimeout(() => { window.location.href = target; }, 1000);

    } else if (msg) {
      msg.textContent = data.message || "Login failed";
      msg.className = "message error";
    }
  } catch (e) {
    console.error(e);
    if (msg) {
      msg.textContent = "Network error";
      msg.className = "message error";
    }
  }
}

/* ---------- REGISTER ---------- */
async function registerUser() {
  const name = document.getElementById("reg-name").value.trim();
  const email = document.getElementById("reg-email").value.trim();
  const phone = document.getElementById("reg-phone") ? document.getElementById("reg-phone").value.trim() : "";
  const dob = document.getElementById("reg-dob") ? document.getElementById("reg-dob").value : "";
  const profession = document.getElementById("reg-profession") ? document.getElementById("reg-profession").value : "";
  const password = document.getElementById("reg-password") ? document.getElementById("reg-password").value : "";

  const msg = document.getElementById("reg-msg");
  if (msg) {
    msg.textContent = "";
    msg.className = "message";
  }

  if (!name || !email || !password) {
    if (msg) {
      msg.textContent = "Please fill in required fields.";
      msg.className = "message error";
    }
    return;
  }

  const body = { name, email, phone, dob, profession, password };

  try {
    const res = await apiFetch("/auth/register", {
      method: "POST",
      body: JSON.stringify(body),
    });

    if (!res) return;

    const data = await res.json();

    if (res.ok) {
      showPopup("Registration successful! Please log in.", () => {
        window.location.href = "login.html";
      });
    } else {
      showPopup(data.message || "Registration failed");
    }
  } catch (e) {
    if (msg) {
      msg.textContent = "Network error";
      msg.className = "message error";
    }
  }
}

/* ---------- DASHBOARD ---------- */
async function loadStockInsights(symbol) {
  const container = document.getElementById("market-insights");
  const sentimentBox = document.getElementById("stock-sentiment-container");
  const newsBox = document.getElementById("stock-news-container");
  if (!container || !sentimentBox || !newsBox) return;

  container.style.display = "block";
  sentimentBox.innerHTML = '<span class="loading-mini">Analyzing sentiment...</span>';
  newsBox.innerHTML = '<span class="loading-mini">Fetching news...</span>';

  try {
    // 1. Fetch Sentiment
    const sentRes = await apiFetch(`/stocks/${symbol}/sentiment`);
    if (sentRes && sentRes.ok) {
      const sentData = await sentRes.json();
      const sClass = sentData.sentiment === "Bullish" ? "text-success" :
        (sentData.sentiment === "Bearish" ? "text-danger" : "text-muted");

      sentimentBox.innerHTML = `
        <div class="sentiment-badge ${sClass}">
          <span class="label">Sentiment:</span>
          <span class="value">${sentData.sentiment}</span>
          <span class="confidence">${sentData.confidence} Confidence</span>
        </div>
      `;
    }

    // 2. Fetch News
    const newsRes = await apiFetch(`/stocks/${symbol}/news`);
    if (newsRes && newsRes.ok) {
      const newsData = await newsRes.json();
      const news = newsData.news || [];

      if (news.length === 0) {
        newsBox.innerHTML = '<p class="text-muted">No recent news found.</p>';
      } else {
        newsBox.innerHTML = `
          <h4>Recent News</h4>
          <ul class="mini-news-list">
            ${news.slice(0, 5).map(n => `
              <li>
                <a href="${n.link}" target="_blank">${n.title}</a>
                <span class="news-publisher">${n.publisher}</span>
              </li>
            `).join('')}
          </ul>
        `;
      }
    }
  } catch (e) {
    console.error("Insights Error:", e);
    container.style.display = "none";
  }
}

// Global state for active indicators
const activeIndicators = {
  rsi: false,
  macd: false,
  bb: false
};

function toggleIndicator(indicatorId) {
  const btn = document.getElementById(`btn-${indicatorId}`);
  if (!btn) return;

  // Toggle active state
  activeIndicators[indicatorId] = !activeIndicators[indicatorId];
  if (activeIndicators[indicatorId]) {
    btn.classList.add('active');
  } else {
    btn.classList.remove('active');
  }

  // Check if we have data to re-render
  if (chartSeries && chartSeries.length > 0) {
    renderChart(chartSeries, currentSymbol);
  }
}

function calculateSMA(data, period, key = 'close') {
  let sma = [];
  for (let i = 0; i < data.length; i++) {
    if (i < period - 1) {
      sma.push(null);
    } else {
      let sum = 0;
      for (let j = 0; j < period; j++) {
        sum += data[i - j][key];
      }
      sma.push(sum / period);
    }
  }
  return sma;
}

function calculateRSI(data, period = 14, key = 'close') {
  let rsi = Array(data.length).fill(null);
  if (data.length <= period) return rsi;

  let gains = 0;
  let losses = 0;

  for (let i = 1; i <= period; i++) {
    let diff = data[i][key] - data[i - 1][key];
    if (diff > 0) gains += diff;
    else losses -= diff;
  }

  let avgGain = gains / period;
  let avgLoss = losses / period;

  for (let i = period; i < data.length; i++) {
    if (i > period) {
      let diff = data[i][key] - data[i - 1][key];
      let gain = diff > 0 ? diff : 0;
      let loss = diff < 0 ? -diff : 0;

      avgGain = (avgGain * (period - 1) + gain) / period;
      avgLoss = (avgLoss * (period - 1) + loss) / period;
    }

    let rs = avgLoss === 0 ? 100 : avgGain / avgLoss;
    rsi[i] = 100 - (100 / (1 + rs));
  }
  return rsi;
}

function calculateBB(data, period = 20, stdDev = 2, key = 'close') {
  let upper = Array(data.length).fill(null);
  let lower = Array(data.length).fill(null);
  let sma = calculateSMA(data, period, key);

  for (let i = period - 1; i < data.length; i++) {
    let sumSquares = 0;
    for (let j = 0; j < period; j++) {
      let diff = data[i - j][key] - sma[i];
      sumSquares += diff * diff;
    }
    let sd = Math.sqrt(sumSquares / period);
    upper[i] = sma[i] + (sd * stdDev);
    lower[i] = sma[i] - (sd * stdDev);
  }
  return { upper, lower, sma };
}

function calculateMACD(data, shortPeriod = 12, longPeriod = 26, signalPeriod = 9, key = 'close') {
  function ema(data, period) {
    let k = 2 / (period + 1);
    let emaArray = Array(data.length).fill(null);
    if (data.length <= period) return emaArray;

    let sum = 0;
    for (let i = 0; i < period; i++) sum += data[i][key];
    let initialEma = sum / period;

    emaArray[period - 1] = initialEma;
    for (let i = period; i < data.length; i++) {
      emaArray[i] = (data[i][key] - emaArray[i - 1]) * k + emaArray[i - 1];
    }
    return emaArray;
  }

  let shortEma = ema(data, shortPeriod);
  let longEma = ema(data, longPeriod);
  let macdLine = Array(data.length).fill(null);

  for (let i = longPeriod - 1; i < data.length; i++) {
    macdLine[i] = shortEma[i] - longEma[i];
  }

  let signalLine = Array(data.length).fill(null);
  let validMacd = macdLine.slice(longPeriod - 1);
  if (validMacd.length > signalPeriod) {
    let k = 2 / (signalPeriod + 1);
    let sum = 0;
    for (let i = 0; i < signalPeriod; i++) sum += validMacd[i];
    let initialSignal = sum / signalPeriod;

    signalLine[longPeriod - 1 + signalPeriod - 1] = initialSignal;
    for (let i = longPeriod - 1 + signalPeriod; i < data.length; i++) {
      signalLine[i] = (macdLine[i] - signalLine[i - 1]) * k + signalLine[i - 1];
    }
  }

  return { macdLine, signalLine };
}

async function loadHistory() {
  const symbolInput = document.getElementById("symbol");
  if (!symbolInput) return;

  const symbol = symbolInput.value.trim().toUpperCase();
  if (!symbol) {
    alert("Please enter a stock symbol");
    return;
  }

  // Find active period
  const activeBtn = document.querySelector(".period-btn.active");
  const period = activeBtn ? activeBtn.getAttribute("data-period") : "1mo";

  const msg = document.getElementById("dash-msg");
  if (msg) msg.textContent = "Loading chart...";

  try {
    const res = await apiFetch(`/stocks/${symbol}/history?period=${period}`);
    if (!res) return;

    if (!res.ok) {
      const err = await res.json();
      throw new Error(err.message || "Failed to load history");
    }

    const json = await res.json();
    const data = json.prices; // Extract the array

    console.log("DEBUG: Loaded history for:", symbol);
    console.log("DEBUG: Data length:", data.length);
    if (data.length > 0) {
      console.log("DEBUG: Last price object:", data[data.length - 1]);
      console.log("DEBUG: Last close:", data[data.length - 1].close);
    }

    chartSeries = data; // Store for toggling
    currentSymbol = symbol;
    renderChart(data, symbol);

    // Fetch News & Sentiment insights
    loadStockInsights(symbol);
    fetchValuation(symbol);
    fetchDetailedFundamentals(symbol); // Phase 5

    // Update current price display
    const priceDisplay = document.getElementById("current-price-display");
    if (priceDisplay && data.length > 0) {
      const latestPrice = data[data.length - 1].close;
      const currencySymbol = typeof getCurrencySymbol === 'function' ? getCurrencySymbol(symbol) : (symbol.endsWith('.NS') || symbol.endsWith('.BO') ? '₹' : '$');
      priceDisplay.textContent = `Current Price: ${currencySymbol}${latestPrice.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
      priceDisplay.style.display = "inline-block";
    }

    if (msg) msg.textContent = "";

  } catch (e) {
    console.error(e);
    if (msg) {
      msg.textContent = e.message;
      msg.className = "message error";
    }
  }
}

function renderChart(data, symbol) {
  // Determine currency based on symbol
  const currencySymbol = getCurrencySymbol(symbol);
  const currencyCode = currencySymbol === "₹" ? "INR" : "USD";

  const seriesData = [{
    name: 'Price',
    type: currentChartType,
    data: data.map(d => ({
      x: new Date(d.date),
      y: currentChartType === 'candlestick'
        ? [d.open, d.high, d.low, d.close]
        : d.close
    }))
  }];

  const yaxes = [{
    seriesName: 'Price',
    tooltip: { enabled: true },
    axisBorder: { show: true, color: '#475569' },
    axisTicks: { show: true, color: '#475569' },
    labels: {
      style: { colors: '#cbd5e1', fontSize: '11px' },
      formatter: (val) => val === undefined || val === null ? "..." : currencySymbol + val.toFixed(2)
    },
    title: {
      text: `Price (${currencyCode})`,
      style: { color: '#94a3b8', fontSize: '13px', fontWeight: 600 }
    }
  }];

  // Add indicators
  if (activeIndicators.bb) {
    const bb = calculateBB(data);
    seriesData.push({
      name: 'BB Upper',
      type: 'line',
      data: data.map((d, i) => ({ x: new Date(d.date), y: bb.upper[i] }))
    });
    seriesData.push({
      name: 'BB Lower',
      type: 'line',
      data: data.map((d, i) => ({ x: new Date(d.date), y: bb.lower[i] }))
    });
  }

  if (activeIndicators.macd) {
    const macd = calculateMACD(data);
    seriesData.push({
      name: 'MACD',
      type: 'line',
      data: data.map((d, i) => ({ x: new Date(d.date), y: macd.macdLine[i] }))
    });
    seriesData.push({
      name: 'MACD Signal',
      type: 'line',
      data: data.map((d, i) => ({ x: new Date(d.date), y: macd.signalLine[i] }))
    });

    // We add a separate y-axis for MACD since its scale is different from price
    yaxes.push({
      seriesName: 'MACD',
      opposite: true,
      axisBorder: { show: true, color: '#475569' },
      axisTicks: { show: true, color: '#475569' },
      labels: {
        style: { colors: '#cbd5e1', fontSize: '11px' },
        formatter: (val) => val === undefined || val === null ? "..." : val.toFixed(2)
      },
      title: {
        text: 'MACD',
        style: { color: '#94a3b8', fontSize: '13px', fontWeight: 600 }
      }
    });

    // Bind tooltip for MACD Signal to the MACD axis as well
    yaxes.push({ seriesName: 'MACD Signal', opposite: true, show: false });
  }

  if (activeIndicators.rsi) {
    const rsi = calculateRSI(data);
    seriesData.push({
      name: 'RSI',
      type: 'line',
      data: data.map((d, i) => ({ x: new Date(d.date), y: rsi[i] }))
    });

    // Add separate y-axis for RSI (scale 0-100)
    yaxes.push({
      seriesName: 'RSI',
      opposite: true,
      min: 0,
      max: 100,
      axisBorder: { show: true, color: '#475569' },
      axisTicks: { show: true, color: '#475569' },
      labels: {
        style: { colors: '#cbd5e1', fontSize: '11px' },
        formatter: (val) => val === undefined || val === null ? "..." : val.toFixed(2)
      },
      title: {
        text: 'RSI',
        style: { color: '#94a3b8', fontSize: '13px', fontWeight: 600 }
      }
    });
  }


  const options = {
    series: seriesData,
    chart: {
      height: 400,
      background: '#0f172a', // Solid dark background for professional export (matches Slate-900)
      fontFamily: 'Inter, sans-serif',
      toolbar: {
        show: true,
        export: {
          csv: {
            filename: `${symbol}_Stock_History`,
            columnDelimiter: ',',
            headerCategory: 'Date',
            headerValue: 'Price',
          },
          svg: {
            filename: `${symbol}_Stock_Chart`,
          },
          png: {
            filename: `${symbol}_Stock_Chart`,
          }
        }
      }
    },
    title: {
      text: `${symbol} Price History`,
      align: 'left',
      margin: 20,
      style: {
        fontSize: '20px',
        fontWeight: '700',
        color: '#f8fafc'
      }
    },
    subtitle: {
      text: 'Source: Stock Prediction System',
      align: 'left',
      margin: 10,
      style: {
        fontSize: '12px',
        color: '#94a3b8'
      }
    },
    theme: { mode: 'dark' },
    grid: {
      borderColor: '#334155',
      strokeDashArray: 4,
      xaxis: { lines: { show: true } },
      yaxis: { lines: { show: true } },
    },
    xaxis: {
      type: 'datetime',
      tooltip: { enabled: true },
      axisBorder: { show: true, color: '#475569' },
      axisTicks: { show: true, color: '#475569' },
      labels: {
        style: { colors: '#cbd5e1', fontSize: '11px' },
        datetimeFormatter: {
          year: 'yyyy',
          month: "MMM 'yy",
          day: 'dd MMM',
          hour: 'HH:mm'
        }
      },
      title: {
        text: 'Date',
        style: { color: '#94a3b8', fontSize: '13px', fontWeight: 600 }
      }
    },
    yaxis: yaxes,
    plotOptions: {
      candlestick: {
        colors: { upward: '#10b981', downward: '#ef4444' },
        wick: { useFillColor: true }
      }
    },
    stroke: {
      curve: 'smooth',
      width: activeIndicators.macd || activeIndicators.rsi || activeIndicators.bb ? 1.5 : 2
    },
    responsive: [
      {
        breakpoint: 768,
        options: {
          chart: {
            height: 300
          },
          xaxis: {
            labels: { show: false } // Hide labels on small screens if crowded
          }
        }
      },
      {
        breakpoint: 480,
        options: {
          chart: {
            height: 250
          }
        }
      }
    ],
  };

  const chartEl = document.querySelector("#stockChart");
  if (!chartEl) return;
  chartEl.innerHTML = "";

  chart = new ApexCharts(chartEl, options);
  chart.render();
}

function setChartType(type) {
  currentChartType = type;

  // Update buttons
  document.querySelectorAll(".toggle-btn").forEach(b => b.classList.remove("active"));
  const btn = document.getElementById(type === 'candlestick' ? 'btn-candle' : 'btn-line');
  if (btn) btn.classList.add("active");

  // Re-render if data exists
  if (chartSeries && chartSeries.length > 0) {
    renderChart(chartSeries, currentSymbol);
  }
}

function setupPeriodButtons() {
  const buttons = document.querySelectorAll(".period-btn");
  buttons.forEach(btn => {
    btn.addEventListener("click", () => {
      buttons.forEach(b => b.classList.remove("active"));
      btn.classList.add("active");
      loadHistory();
    });
  });
}

async function predict() {
  const symbolInput = document.getElementById("symbol");
  if (!symbolInput) return;
  const symbol = symbolInput.value.trim().toUpperCase();

  // Support for Button Group (Tabs) or Fallback to Select
  let interval = "1d";
  const intervalGroup = document.getElementById("predict-interval-group");
  if (intervalGroup) {
    const activeBtn = intervalGroup.querySelector(".interval-btn.active");
    if (activeBtn) interval = activeBtn.getAttribute("data-value");
  } else {
    const intervalSelect = document.getElementById("predict-interval");
    if (intervalSelect) interval = intervalSelect.value;
  }

  if (!symbol) { alert("Enter symbol first"); return; }

  const list = document.getElementById("predictions");
  const msg = document.getElementById("dash-msg");
  if (!list) return;

  list.innerHTML = "<li>Loading predictions...</li>";

  try {
    const res = await apiFetch(`/stocks/${symbol}/predict?days=5&interval=${interval}`);
    if (!res) return;

    if (!res.ok) {
      const err = await res.json();
      list.innerHTML = `<li style="color:#ff7675;">${err.message || 'Error loading predictions'}</li>`;
      return;
    }

    const data = await res.json();
    list.innerHTML = "";

    if (data.predictions) {
      if (data.ai_confidence_score !== undefined) {
        let confColor = data.ai_confidence_score > 75 ? '#00b894' : data.ai_confidence_score > 50 ? '#fdcb6e' : '#d63031';
        const confLi = document.createElement("li");
        confLi.innerHTML = `<span style="color:#b2bec3; font-size:0.85rem;">AI Confidence:</span> <span style="color:${confColor}; font-weight:bold;">${data.ai_confidence_score}%</span>`;
        confLi.style.marginBottom = "10px";
        confLi.style.borderBottom = "1px solid #334155";
        confLi.style.paddingBottom = "5px";
        list.appendChild(confLi);
      }

      data.predictions.forEach((p, idx) => {
        const li = document.createElement("li");

        li.classList.add("prediction-item");
        li.style.animationDelay = `${idx * 0.1}s`;

        // Trend logic
        let trendClass = "";
        if (idx > 0) {
          if (data.predictions[idx - 1].predicted_close < p.predicted_close) trendClass = "price-up";
          else if (data.predictions[idx - 1].predicted_close > p.predicted_close) trendClass = "price-down";
        }
        if (trendClass) li.classList.add(trendClass);

        const d = new Date(p.date);
        let dateStr;
        if (interval === '1d') {
          dateStr = d.toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' });
        } else {
          // Intraday: show Time
          // dateStr = d.toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit', hour12: false });
          // Combined
          dateStr = d.toLocaleDateString('en-US', { weekday: 'short' }) + ' ' + d.toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit', hour12: false });
        }

        // Determine currency based on symbol
        const currencySymbol = getCurrencySymbol(symbol);

        li.innerHTML = `
               <span class="pred-date">${dateStr}</span>
               <span class="pred-price">${currencySymbol}${p.predicted_close.toFixed(2)}</span>
             `;
        list.appendChild(li);
      });
    }
  } catch (e) {
    list.innerHTML = "<li>Error loading predictions</li>";
  }
}

/* ---------- REPORT PAGE: PORTFOLIO ---------- */
async function loadUserPortfolio() {
  const tableBody = document.getElementById("positions-table-body");
  if (!tableBody) return; // Not on report page, exit immediately without checking auth

  const token = requireAuth();
  if (!token) return;

  const msg = document.getElementById("prof-msg");
  const totalEl = document.getElementById("pf-total");
  const countEl = document.getElementById("pf-count");

  if (tableBody) tableBody.innerHTML = '<tr><td colspan="8" style="text-align:center;">Loading positions...</td></tr>';
  if (msg) msg.textContent = "";

  if (!totalEl) return;

  try {
    const res = await apiFetch("/reports/portfolio");
    if (!res) { console.error("DEBUG: Portfolio API fetch returned null"); return; }
    const data = await res.json();
    console.log("DEBUG: Portfolio data fetched:", data);

    // Update Summary
    if (totalEl) totalEl.textContent = data.total_value.toFixed(2);

    // Update Total Invested
    const investedEl = document.getElementById("pf-invested");
    if (investedEl && data.total_invested !== undefined) {
      investedEl.textContent = data.total_invested.toFixed(2);
    }

    if (countEl) countEl.textContent = data.positions ? data.positions.length : 0;

    // Clear loading
    tableBody.innerHTML = "";

    if (!data.positions || data.positions.length === 0) {
      tableBody.innerHTML = '<tr><td colspan="8" style="text-align:center; color:var(--text-muted);">No positions found.</td></tr>';
      return;
    }

    data.positions.forEach((p) => {
      const tr = document.createElement("tr");

      // Calculations
      const qty = Number(p.quantity);
      const avg = Number(p.avg_price);
      const latest = Number(p.latest_price);

      // New fields from backend
      const plValue = Number(p.profit_loss);
      const chgPct = Number(p.change_pct);

      const currentValue = (latest * qty).toFixed(2);
      const pl = plValue.toFixed(2);
      const pct = chgPct.toFixed(2) + "%";

      const plClass = plValue >= 0 ? "price-up" : "price-down";
      const sign = plValue >= 0 ? "+" : "";

      // Determine currency based on symbol
      const currencySymbol = getCurrencySymbol(p.symbol);

      tr.innerHTML = `
        <td>
          <a href="dashboard.html?symbol=${p.symbol}" 
             style="color:var(--primary); text-decoration:none; font-weight:700; transition:color 0.2s;"
             onmouseover="this.style.color='#fff'" 
             onmouseout="this.style.color='var(--primary)'">
            ${p.symbol}
          </a>
        </td>
        <td>${qty}</td>
        <td>${currencySymbol}${avg.toFixed(2)}</td>
        <td>${currencySymbol}${latest.toFixed(2)}</td>
        <td style="color:#aaa;">${p.purchase_date ? new Date(p.purchase_date).toLocaleDateString() : '-'}</td>
        <td style="font-weight:600;">${currencySymbol}${currentValue}</td>
        <td class="${plClass}">${sign}${currencySymbol}${pl}</td>
        <td class="${plClass}">${sign}${pct}</td>
      `;

      tableBody.appendChild(tr);
    });

  } catch (e) {
    console.error("DEBUG: Portfolio Rendering Error:", e);
    if (tableBody) tableBody.innerHTML = '<tr><td colspan="8" style="text-align:center; color:#ef4444;">Error loading positions. Check console.</td></tr>';
  }
}

async function deletePortfolioPosition(symbol) {
  const token = localStorage.getItem("token");
  if (!token) return;

  if (!confirm(`Are you sure you want to DELETE your position in ${symbol} from the portfolio records? This validation is irreversible.`)) {
    return;
  }

  try {
    const res = await apiFetch("/reports/portfolio", {
      method: "DELETE",
      body: JSON.stringify({ symbol })
    });
    if (!res) return;

    const data = await res.json();

    if (res.ok) {
      showPopup(`Success! Deleted ${symbol} from portfolio.`);
      loadUserPortfolio(); // Reload table
    } else {
      showPopup(data.message || "Failed to delete position");
    }
  } catch (e) {
    console.error(e);
    showPopup("Network Error");
  }
}

function initPortfolioUI() {
  const addBtn = document.getElementById("add-pos-btn");
  const modal = document.getElementById("add-pos-modal");
  const cancelBtn = document.getElementById("cancel-pos-btn");
  const submitBtn = document.getElementById("submit-pos-btn");

  if (!addBtn || !modal) return;

  function closeMod() { modal.style.display = "none"; }

  addBtn.addEventListener("click", () => {
    modal.style.display = "flex";
  });

  cancelBtn.addEventListener("click", closeMod);

  submitBtn.addEventListener("click", async () => {
    const sym = document.getElementById("add-symbol").value.trim();
    const qty = document.getElementById("add-qty").value;
    const price = document.getElementById("add-price").value;
    const pDate = document.getElementById("add-date").value; // YYYY-MM-DD

    if (!sym || !qty || !price || !pDate) {
      alert("Please fill all fields (Symbol, Qty, Price, Date)");
      return;
    }

    await addPortfolioPosition(sym, qty, price, pDate);
    closeMod();
    // Clear inputs
    document.getElementById("add-qty").value = "";
    document.getElementById("add-price").value = "";
    document.getElementById("add-date").value = "";
  });

  /* Delete Position Modal Logic */
  const delBtn = document.getElementById("del-pos-btn");
  const delModal = document.getElementById("del-pos-modal");
  const cancelDelBtn = document.getElementById("cancel-del-btn");
  const submitDelBtn = document.getElementById("submit-del-btn");
  const delSelect = document.getElementById("del-symbol-select");

  if (delBtn && delModal) {
    function closeDelMod() { delModal.style.display = "none"; }

    delBtn.addEventListener("click", async () => {
      // Populate dropdown
      delSelect.innerHTML = '<option value="" disabled selected>Loading...</option>';
      delModal.style.display = "flex";

      const token = requireAuth();
      if (!token) return;

      try {
        // Re-use portfolio endpoint
        const res = await apiFetch("/reports/portfolio");
        if (!res) return;

        if (!res.ok) throw new Error("Failed to load");

        const data = await res.json();

        delSelect.innerHTML = '<option value="" disabled selected>Select a symbol</option>';

        if (data.positions && data.positions.length > 0) {
          data.positions.forEach(p => {
            const opt = document.createElement("option");
            opt.value = p.symbol;
            opt.textContent = `${p.symbol} (${p.quantity})`;
            delSelect.appendChild(opt);
          });
        } else {
          const opt = document.createElement("option");
          opt.value = "";
          opt.disabled = true;
          opt.textContent = "No positions found";
          delSelect.appendChild(opt);
        }

      } catch (e) {
        console.error(e);
        delSelect.innerHTML = '<option value="" disabled selected>Error loading symbols</option>';
      }
    });

    cancelDelBtn.addEventListener("click", closeDelMod);

    submitDelBtn.addEventListener("click", async () => {
      const sym = delSelect.value;
      if (!sym) {
        alert("Please select a symbol");
        return;
      }

      await deletePortfolioPosition(sym);
      closeDelMod();
      delSelect.value = "";
    });
  }
}

async function addPortfolioPosition(symbol, quantity, avg_price, purchase_date) {
  const token = requireAuth();
  if (!token) return;

  try {
    const res = await apiFetch("/reports/portfolio", {
      method: "POST",
      body: JSON.stringify({ symbol, quantity, avg_price, purchase_date })
    });
    if (!res) return;

    const data = await res.json();
    if (res.ok) {
      showPopup("Added successfully!");
      loadUserPortfolio(); // Refresh table
    } else {
      showPopup(data.message || "Failed to add position");
    }
  } catch (e) {
    console.error(e);
    showPopup("Network Error");
  }
}

/* ---------- WATCHLIST LOGIC ---------- */
const WATCHLIST_KEY = "user_watchlist_symbols";

function initWatchlist() {
  const addBtn = document.getElementById("add-watchlist-btn");
  const input = document.getElementById("watchlist-input");

  if (!addBtn || !input) return;

  renderWatchlist();

  addBtn.addEventListener("click", () => {
    const symbol = input.value.trim().toUpperCase();
    if (!symbol) return;
    addToWatchlist(symbol);
    input.value = "";
  });

  input.addEventListener("keypress", (e) => {
    if (e.key === "Enter") addBtn.click();
  });
}

function getWatchlist() {
  const stored = localStorage.getItem(WATCHLIST_KEY);
  return stored ? JSON.parse(stored) : ["RELIANCE.NS", "TCS.NS", "INFY.NS"];
}

function addToWatchlist(symbol) {
  let list = getWatchlist();
  if (list.includes(symbol)) {
    showPopup(`Symbol ${symbol} is already in the watchlist.`);
    return;
  }
  list.push(symbol);
  localStorage.setItem(WATCHLIST_KEY, JSON.stringify(list));
  renderWatchlist();
}

function removeFromWatchlist(symbol) {
  let list = getWatchlist();
  list = list.filter(s => s !== symbol);
  localStorage.setItem(WATCHLIST_KEY, JSON.stringify(list));
  renderWatchlist();
}

async function renderWatchlist() {
  const listEl = document.getElementById("watchlist-list");
  if (!listEl) return;

  const symbols = getWatchlist();
  listEl.innerHTML = "";

  if (symbols.length === 0) {
    listEl.innerHTML = `<li style="color:var(--text-muted); font-size:0.8rem; text-align:center;">No symbols watched.</li>`;
    return;
  }

  symbols.forEach(sym => {
    const li = document.createElement("li");
    li.id = `wl-item-${sym}`;
    li.style.cssText = "background:rgba(255,255,255,0.05); padding:8px 12px; border-radius:8px; display:flex; justify-content:space-between; align-items:center; cursor:pointer; transition:background 0.2s;";
    li.innerHTML = `
      <div class="wl-content" style="flex:1;">
        <div style="font-weight:600; font-size:0.9rem;">${sym}</div>
        <div class="wl-price" style="font-size:0.8rem; color:var(--text-muted);">Loading...</div>
      </div>
      <button class="wl-remove" style="background:transparent; border:none; color:var(--text-muted); cursor:pointer; font-size:1.1rem;">&times;</button>
    `;

    // Wire events
    li.querySelector(".wl-content").addEventListener("click", () => loadFromWatchlist(sym));
    li.querySelector(".wl-remove").addEventListener("click", (e) => {
      e.stopPropagation();
      removeFromWatchlist(sym);
    });

    // Hover effects
    li.onmouseover = () => li.style.background = "rgba(255,255,255,0.1)";
    li.onmouseout = () => li.style.background = "rgba(255,255,255,0.05)";

    listEl.appendChild(li);

    fetchWatchlistPrice(sym);
  });
}

function loadFromWatchlist(symbol) {
  const input = document.getElementById("symbol");
  if (input) {
    input.value = symbol;
    loadHistory();
  } else {
    // If not on dashboard, redirect
    localStorage.setItem("last_search_symbol", symbol);
    window.location.href = "dashboard.html";
  }
}

async function fetchWatchlistPrice(symbol) {
  const token = localStorage.getItem("token");
  if (!token) return;

  try {
    const res = await apiFetch(`/stocks/${symbol}/history?period=1d`);
    if (!res) return;

    if (!res.ok) throw new Error("Failed");

    const json = await res.json();
    const data = json.prices;
    if (data && data.length > 0) {
      const latest = data[data.length - 1];
      const itemEl = document.getElementById(`wl-item-${symbol}`);
      const priceDiv = itemEl ? itemEl.querySelector(".wl-price") : null;
      if (priceDiv) {
        // Determine currency based on symbol
        const currencySymbol = getCurrencySymbol(symbol);
        priceDiv.textContent = `${currencySymbol}${latest.close.toFixed(2)}`;
        priceDiv.style.color = "#fff";
      }
    }
  } catch (e) {
    const itemEl = document.getElementById(`wl-item-${symbol}`);
    const priceDiv = itemEl ? itemEl.querySelector(".wl-price") : null;
    if (priceDiv) priceDiv.textContent = "-";
  }
}

/* ---------- GLOBAL INITIALIZATION ---------- */
document.addEventListener("DOMContentLoaded", () => {

  updateNavbar();

  if (window.location.pathname.endsWith("/") || window.location.pathname.includes("index.html") || window.location.pathname === "") {
    if (localStorage.getItem("token")) {
      loadMorningBrief();
    }
  }

  initWatchlist();
  initTooltips();

  // Wiring Buttons with Sounds
  const registerBtn = document.getElementById("register-btn");
  if (registerBtn) {
    registerBtn.addEventListener("click", () => { registerUser(); });
    // Also allow enter key on password field
    const regPass = document.getElementById("reg-password");
    if (regPass) {
      regPass.addEventListener("keypress", (e) => { if (e.key === "Enter") registerBtn.click(); });
    }
  }

  const loginBtn = document.getElementById("login-btn");
  if (loginBtn) {
    loginBtn.addEventListener("click", () => { login(); });
    // Also allow enter key on password field
    const loginPass = document.getElementById("password");
    if (loginPass) {
      loginPass.addEventListener("keypress", (e) => { if (e.key === "Enter") loginBtn.click(); });
    }
  }

  // Nav link clicks - no sounds
  document.querySelectorAll(".ds-nav-link, .ds-btn").forEach(el => {
    // Sounds removed - only notification alerts play sounds
  });

  const historyBtn = document.getElementById("history-btn");
  if (historyBtn) historyBtn.addEventListener("click", loadHistory);

  const predictBtn = document.getElementById("predict-btn");
  if (predictBtn) predictBtn.addEventListener("click", predict);

  initOnboarding();
  initSearchAutocomplete();

  // Dashboard specific
  setupPeriodButtons();


  // Auto Load Dashboard Search
  if (window.location.pathname.includes("dashboard.html")) {

    const urlParams = new URLSearchParams(window.location.search);
    const urlSymbol = urlParams.get('symbol');
    const stored = localStorage.getItem("last_search_symbol");

    const symbolInput = document.getElementById("symbol");

    if (symbolInput) {
      if (urlSymbol) {
        symbolInput.value = urlSymbol;
        if (localStorage.getItem("token")) loadHistory();
      } else if (stored) {
        symbolInput.value = stored;
        localStorage.removeItem("last_search_symbol");
        if (localStorage.getItem("token")) loadHistory();
      }
    }

    // Load Phase 3 Market Intelligence Widgets
    fetchMarketIntell();
  }

  /* ---------- VIRTUAL TRADING INIT ---------- */
  const tradeBtn = document.getElementById("trade-btn");
  if (tradeBtn) tradeBtn.addEventListener("click", openTradeModal);

  initWalletDisplay();

  // Portfolio Page Specific
  if (window.location.pathname.includes("portfolio.html")) {
    console.log("Initializing Portfolio Page...");
    initPortfolioUI();
    loadUserPortfolio();
    renderPortfolioAnalytics(); // Phase 3 Portfolio Analytics
  }

  // Trade Page Specific
  if (window.location.pathname.includes("trade.html")) {
    console.log("Initializing Trade Page...");
    initTradePage();
  }

}); // End of Global Initialization


async function fetchPageWalletAndHoldings(symbol) {
  try {
    const res = await apiFetch("/reports/portfolio");
    if (!res) return;

    const data = await res.json();

    if (data.wallet_balance !== undefined) {
      const formatted = `$${data.wallet_balance.toFixed(2)}`;
      const pc = document.getElementById("page-cash");
      if (pc) pc.textContent = formatted;

      const wb = document.getElementById("wallet-balance");
      if (wb) wb.textContent = formatted;

      localStorage.setItem("wallet_balance", data.wallet_balance);
    }

    const position = data.positions ? data.positions.find(p => p.symbol === symbol) : null;
    const ow = document.getElementById("page-owned");
    if (ow) ow.textContent = position ? position.quantity : 0;

  } catch (e) {
    console.error("Error fetching trade info", e);
  }
}

// --- Global Trade Page State ---
let pageTradeMode = 'buy';
let pageCurrentPrice = 0;

async function executePageTrade() {
  const qtyInput = document.getElementById("page-quantity");
  const qty = qtyInput ? qtyInput.value : 0;
  const symbol = document.getElementById("page-symbol-display").textContent;
  const token = localStorage.getItem("token");
  const msg = document.getElementById("page-trade-msg");
  const btn = document.getElementById("page-submit-btn");

  if (qty <= 0) { alert("Invalid quantity"); return; }
  if (!token) { alert("Please login"); return; }

  // New Client-Side Validation
  if (pageTradeMode === 'sell') {
    const ownedText = document.getElementById("page-owned").textContent;
    // content is like "5 Shares" or just "0" initially?
    // fetchPageWalletAndHoldings sets it as `${holdings} Shares`
    const owned = parseInt(ownedText) || 0;

    if (qty > owned) {
      msg.textContent = `Insufficient shares. You own ${owned}.`;
      msg.style.color = "#ef4444";
      return;
    }
  }

  const endpoint = pageTradeMode === 'buy' ? '/trade/buy' : '/trade/sell';

  btn.disabled = true;
  msg.textContent = "Processing...";
  msg.style.color = "#ccc";

  try {
    const res = await apiFetch(endpoint, {
      method: "POST",
      body: JSON.stringify({ symbol, quantity: qty })
    });

    if (!res) return;

    const data = await res.json();

    if (res.ok) {
      msg.textContent = `Success! ${pageTradeMode.toUpperCase()} executed.`;
      msg.style.color = "#10b981";
      // No sound on trade execution

      if (data.new_balance !== undefined) {
        const formatted = `$${data.new_balance.toFixed(2)}`;
        document.getElementById("page-cash").textContent = formatted;
        document.getElementById("wallet-balance").textContent = formatted;
      }

      // Refresh holdings
      fetchPageWalletAndHoldings(symbol);

      setTimeout(() => {
        msg.textContent = "";
        btn.disabled = false;
      }, 2000);
    } else {
      msg.textContent = data.message || "Failed";
      msg.style.color = "#ef4444";
      btn.disabled = false;
    }
  } catch (e) {
    msg.textContent = "Network Error";
    msg.style.color = "#ef4444";
    btn.disabled = false;
  }
}

function initWalletDisplay() {
  const balance = localStorage.getItem("wallet_balance");
  if (balance) {
    const el = document.getElementById("wallet-balance");
    if (el) {
      el.textContent = `$${parseFloat(balance).toFixed(2)}`;
      document.getElementById("wallet-display").style.display = "flex";
    }
  }
}

/* ---------- ADMIN DASHBOARD ---------- */
/* ---------- ADMIN DASHBOARD (PAGINATION & FILTERING) ---------- */
let allUsers = [];
let filteredUsers = [];
let currentPage = 1;
const itemsPerPage = 10;

async function loadAdminUsers() {
  const tableBody = document.getElementById("users-table-body");
  if (!tableBody) return;

  const msg = document.getElementById("admin-msg");
  if (msg) msg.textContent = "Loading users...";

  try {
    const res = await apiFetch("/admin/users");
    if (!res) return;
    const data = await res.json();

    if (!res.ok) {
      if (msg) {
        msg.textContent = data.message || "Failed to load users";
        msg.className = "message error";
      }
      return;
    }

    if (msg) msg.textContent = "";

    // Store data globally
    allUsers = data.users || [];

    // Initial Filter & Render
    applyFilterAndRender();

  } catch (e) {
    console.error(e);
    if (msg) {
      msg.textContent = "Network Error";
      msg.className = "message error";
    }
  }
}

// Global Filter Function
window.filterUsers = function () {
  applyFilterAndRender();
}

function applyFilterAndRender() {
  const searchInput = document.getElementById("user-search");
  const roleSelect = document.getElementById("role-filter");

  const searchTerm = searchInput ? searchInput.value.toLowerCase() : "";
  const roleValue = roleSelect ? roleSelect.value : "all";

  filteredUsers = allUsers.filter(user => {
    const matchesSearch = user.name.toLowerCase().includes(searchTerm) || user.email.toLowerCase().includes(searchTerm);
    const matchesRole = roleValue === "all" ? true : user.role === roleValue;
    return matchesSearch && matchesRole;
  });

  currentPage = 1;
  renderUsersTable();
}

function renderUsersTable() {
  const tableBody = document.getElementById("users-table-body");
  const selectAllCb = document.getElementById("select-all-users");
  if (!tableBody) return;

  tableBody.innerHTML = "";
  if (selectAllCb) selectAllCb.checked = false;

  if (filteredUsers.length === 0) {
    tableBody.innerHTML = '<tr><td colspan="9" style="text-align:center; color:var(--text-muted); padding: 2rem;">No users found matching your criteria.</td></tr>';
    updatePaginationControls();
    return;
  }

  const startIndex = (currentPage - 1) * itemsPerPage;
  const endIndex = Math.min(startIndex + itemsPerPage, filteredUsers.length);
  const pageUsers = filteredUsers.slice(startIndex, endIndex);

  pageUsers.forEach(u => {
    const tr = document.createElement("tr");

    const roleBadge = u.role === 'admin'
      ? '<span style="background:rgba(99,102,241,0.2); color:#818cf8; padding:2px 8px; border-radius:12px; font-size:0.75rem; border:1px solid rgba(99,102,241,0.3);">Admin</span>'
      : '<span style="background:rgba(148,163,184,0.2); color:#94a3b8; padding:2px 8px; border-radius:12px; font-size:0.75rem;">User</span>';

    let actionHtml = '';
    if (u.role === 'admin' || u.email === '40tarun02@gmail.com') {
      actionHtml = '<span style="color:#64748b; font-size:0.8rem;">Locked / Admin</span>';
    } else {
      actionHtml = `
               <button onclick="promoteUser(${u.id}, '${u.email}')" style="background:transparent; border:none; cursor:pointer; margin-right:8px;" title="Promote to Admin">⬆️</button>
               <button onclick="confirmDeleteUser(${u.id}, '${u.email}')" style="background:transparent; border:none; cursor:pointer; color:#ef4444;" title="Remove User">🗑️</button>
             `;
    }

    tr.innerHTML = `
            <td>#${u.id}</td>
            <td style="font-weight:600; color:#fff;">${u.name}</td>
            <td>${u.email}</td>
            <td>${u.phone || '-'}</td>
            <td>${u.dob || '-'}</td>
            <td>${u.profession || '-'}</td>
            <td>${roleBadge}</td>
            <td>${actionHtml}</td>
        `;
    tableBody.appendChild(tr);
  });

  updatePaginationControls();
}

function updatePaginationControls() {
  const prevBtn = document.getElementById("prev-page-btn");
  const nextBtn = document.getElementById("next-page-btn");
  const pageInfo = document.getElementById("page-info");

  if (!prevBtn || !nextBtn || !pageInfo) return;

  const totalPages = Math.ceil(filteredUsers.length / itemsPerPage) || 1;

  pageInfo.textContent = `Page ${currentPage} of ${totalPages}`;

  prevBtn.disabled = currentPage === 1;
  nextBtn.disabled = currentPage === totalPages;

  prevBtn.onclick = () => { if (currentPage > 1) { currentPage--; renderUsersTable(); } };
  nextBtn.onclick = () => { if (currentPage < totalPages) { currentPage++; renderUsersTable(); } };
}

window.toggleSelectAll = function (source) { }

// Auto-run logic
if (window.location.pathname.endsWith("admin.html")) {
  // We don't call loadAdminUsers immediately here because body onload might call it via showAdminSection
  // But showAdminSection calls loadAdminUsers only when section is 'users'.
  // We can leave it to the UI to trigger.
}

/* ---------- CONTACT FORM ---------- */
function initContactForm() {
  const form = document.getElementById("contact-form");
  if (!form) return;

  form.addEventListener("submit", async (e) => {
    e.preventDefault();
    const btn = form.querySelector("button[type='submit']");
    const originalText = btn.textContent;
    btn.textContent = "Sending...";
    btn.disabled = true;

    const formData = {
      name: document.getElementById("name").value.trim(),
      email: document.getElementById("email").value.trim(),
      subject: document.getElementById("subject").value.trim(),
      message: document.getElementById("message").value.trim()
    };

    try {
      const res = await apiFetch("/contact", {
        method: "POST",
        body: JSON.stringify(formData)
      });

      const data = await res.json();

      if (res.ok) {
        showPopup("Message sent successfully!", () => {
          form.reset();
        });
      } else {
        showPopup(data.message || "Failed to send message.");
      }
    } catch (err) {
      console.error(err);
      showPopup("Network error. Please try again.");
    } finally {
      btn.textContent = originalText;
      btn.disabled = false;
    }
  });
}

// Initialize on load
if (document.getElementById("contact-form")) {
  initContactForm();
}


/* ---------- ADMIN MESSAGES (PAGINATION) ---------- */
let allMessages = [];
let currentMsgPage = 1;

async function loadAdminMessages() {
  const tableBody = document.getElementById("messages-table-body");
  const statusMsg = document.getElementById("admin-msgs-status");
  if (!tableBody) return;

  const token = requireAuth();
  if (!token) return;

  if (statusMsg) {
    statusMsg.textContent = "Loading messages...";
    statusMsg.className = "message";
  }
  tableBody.innerHTML = '<tr><td colspan="8" style="text-align:center;">Loading...</td></tr>';

  try {
    const res = await apiFetch("/admin/messages");
    if (!res) return;

    const data = await res.json();

    if (!res.ok) {
      if (statusMsg) {
        statusMsg.textContent = data.message || "Failed to load messages";
        statusMsg.className = "message error";
      }
      tableBody.innerHTML = '<tr><td colspan="8" style="text-align:center;">Error loading messages</td></tr>';
      return;
    }

    if (statusMsg) statusMsg.textContent = "";
    allMessages = data.messages || [];
    currentMsgPage = 1;
    renderMessagesTable();

  } catch (e) {
    console.error("Error loading messages:", e);
    if (statusMsg) {
      statusMsg.textContent = "Error: " + e.message;
      statusMsg.className = "message error";
    }
  }
}

let currentRenderedMessages = [];

function renderMessagesTable(dataList = null) {
  const tableBody = document.getElementById("messages-table-body");
  const selectAllCb = document.getElementById("select-all-msgs");
  if (!tableBody) return;

  tableBody.innerHTML = "";
  if (selectAllCb) selectAllCb.checked = false;

  // Update the currently rendered list reference
  currentRenderedMessages = dataList || allMessages;

  if (currentRenderedMessages.length === 0) {
    tableBody.innerHTML = '<tr><td colspan="8" style="text-align:center; color:var(--text-muted); padding: 2rem;">No messages found.</td></tr>';
    updateMsgPagination();
    return;
  }

  const startIndex = (currentMsgPage - 1) * itemsPerPage;
  const endIndex = Math.min(startIndex + itemsPerPage, currentRenderedMessages.length);
  const pageMsgs = currentRenderedMessages.slice(startIndex, endIndex);

  pageMsgs.forEach(msg => {
    const tr = document.createElement("tr");
    const dateStr = msg.timestamp ? new Date(msg.timestamp).toLocaleString() : 'N/A';
    const shortMsg = msg.message.length > 50 ? msg.message.substring(0, 50) + "..." : msg.message;

    tr.innerHTML = `
            <td>#${msg.id}</td>
            <td style="font-size:0.85rem; color:#aaa;">${dateStr}</td>
            <td style="font-weight:600; color:#fff;">${msg.name}</td>
            <td>${msg.email}</td>
            <td>${msg.subject || '-'}</td>
            <td style="color:#ccc;">${shortMsg}</td>
            <td>
                <button onclick="viewMessage('${msg.id}', '${escapeHtml(msg.name)}', '${escapeHtml(msg.email)}', '${escapeHtml(msg.subject || "")}', '${escapeHtml(msg.message)}', '${dateStr}')" 
                        class="action-btn view-btn" title="View Details">
                    👁️
                </button>
            </td>
        `;
    tableBody.appendChild(tr);
  });

  updateMsgPagination();
}

function updateMsgPagination() {
  const prevBtn = document.getElementById("msg-prev-page-btn");
  const nextBtn = document.getElementById("msg-next-page-btn");
  const pageInfo = document.getElementById("msg-page-info");

  if (!prevBtn || !nextBtn || !pageInfo) return;

  const totalPages = Math.ceil(currentRenderedMessages.length / itemsPerPage) || 1;
  pageInfo.textContent = `Page ${currentMsgPage} of ${totalPages}`;

  prevBtn.disabled = currentMsgPage === 1;
  nextBtn.disabled = currentMsgPage === totalPages;

  prevBtn.onclick = () => { if (currentMsgPage > 1) { currentMsgPage--; renderMessagesTable(currentRenderedMessages); } };
  nextBtn.onclick = () => { if (currentMsgPage < totalPages) { currentMsgPage++; renderMessagesTable(currentRenderedMessages); } };
}

window.toggleSelectAllMsgs = function (source) { }


// Global exports
window.loadAdminMessages = loadAdminMessages;
window.renderMessagesTable = renderMessagesTable;
window.loadAdminUsers = loadAdminUsers;

/* ---------- MESSAGE FILTERING ---------- */
let filteredMessages = [];

window.filterMessages = function () {
  const searchInput = document.getElementById("msg-search");
  const searchTerm = searchInput ? searchInput.value.toLowerCase() : "";

  filteredMessages = allMessages.filter(msg => {
    return (
      msg.name.toLowerCase().includes(searchTerm) ||
      msg.email.toLowerCase().includes(searchTerm) ||
      (msg.subject && msg.subject.toLowerCase().includes(searchTerm)) ||
      msg.message.toLowerCase().includes(searchTerm)
    );
  });

  currentMsgPage = 1;
  renderFilteredMessages();
}

// Separate render for filtered state (logic reused)
function renderFilteredMessages() {
  // Temporarily swap allMessages for filtered rendering, then swap back 
  // or just pass a list to renderMessagesTable.
  // Let's refactor renderMessagesTable to take an optional list.
  renderMessagesTable(filteredMessages);
}

// REFACTOR renderMessagesTable to accept list
// Actually update it in place since it's cleaner.


// Helper to prevent XSS
function escapeHtml(text) {
  if (!text) return "";
  return text
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#039;");
}

/* ---------- MESSAGE MODAL ---------- */
function viewMessage(id, name, email, subject, message, date) {
  document.getElementById("msg-modal-from").textContent = name;
  document.getElementById("msg-modal-email").textContent = email;
  document.getElementById("msg-modal-date").textContent = date;
  document.getElementById("msg-modal-subject").textContent = subject || "(No Subject)";
  document.getElementById("msg-modal-body").textContent = message;

  // Setup Reply Button
  const replyBtn = document.getElementById("msg-modal-reply-btn");
  if (replyBtn) {
    replyBtn.href = `mailto:${email}?subject=Re: ${escapeHtml(subject || 'Inquiry')}`;
  }

  const modal = document.getElementById("message-modal");
  if (modal) {
    modal.style.display = "flex";
    // Trigger reflow
    void modal.offsetWidth;
    modal.classList.add("show");
  }
}

function closeMessageModal() {
  const modal = document.getElementById("message-modal");
  if (modal) {
    modal.classList.remove("show");
    setTimeout(() => {
      modal.style.display = "none";
    }, 300);
  }
}

// Close modal on outside click
window.onclick = function (event) {
  const modal = document.getElementById("message-modal");
  if (event.target == modal) {
    closeMessageModal();
  }
}

// Global exports
window.viewMessage = viewMessage;
window.closeMessageModal = closeMessageModal;
window.escapeHtml = escapeHtml;

/* ---------- MULTI-ADMIN & LOGS ---------- */
async function loadAdmins() {
  const tableBody = document.getElementById("admins-table-body");
  if (!tableBody) return;

  tableBody.innerHTML = '<tr><td colspan="5" style="text-align:center;">Loading...</td></tr>';

  try {
    const res = await apiFetch("/admin/users");
    if (!res) return;

    if (!res.ok) throw new Error("Failed to load users");
    const data = await res.json();

    // Filter for admins
    const admins = data.users.filter(u => u.role === 'admin');

    tableBody.innerHTML = "";
    if (admins.length === 0) {
      tableBody.innerHTML = '<tr><td colspan="5" style="text-align:center;">No admins found.</td></tr>';
      return;
    }

    admins.forEach(u => {
      const tr = document.createElement("tr");
      // Super Admin check
      const isSuper = u.email === '40tarun02@gmail.com';

      let actionBtn = "";
      if (isSuper) {
        actionBtn = '<span style="color:#64748b; font-size:0.8rem;">Super Admin</span>';
      } else {
        // Add Revoke button
        actionBtn = `<button onclick="revokeAdmin(${u.id}, '${u.email}')" style="background:#ef4444; color:white; border:none; padding:4px 8px; border-radius:4px; cursor:pointer;" title="Revoke Admin">Revoke</button>`;
      }

      tr.innerHTML = `
        <td>#${u.id}</td>
        <td style="font-weight:600; color:#fff;">${u.name}</td>
        <td>${u.email}</td>
        <td><span style="background:rgba(99,102,241,0.2); color:#818cf8; padding:2px 8px; border-radius:12px; font-size:0.75rem; border:1px solid rgba(99,102,241,0.3);">Admin</span></td>
        <td>${actionBtn}</td>
      `;
      tableBody.appendChild(tr);
    });
  } catch (e) {
    console.error(e);
    tableBody.innerHTML = '<tr><td colspan="5" style="text-align:center;">Error loading admins</td></tr>';
  }
}

async function loadAdminLogs() {
  const tableBody = document.getElementById("logs-table-body");
  if (!tableBody) return;

  tableBody.innerHTML = '<tr><td colspan="5" style="text-align:center;">Loading logs...</td></tr>';

  try {
    const res = await apiFetch("/admin/logs");
    if (!res) return;

    if (res.status === 403) {
      tableBody.innerHTML = '<tr><td colspan="5" style="text-align:center; color:#ef4444;">Access Denied: Super Admin only.</td></tr>';
      return;
    }

    if (!res.ok) throw new Error("Failed to load logs");

    const data = await res.json();
    const logs = data.logs;

    tableBody.innerHTML = "";
    if (!logs || logs.length === 0) {
      tableBody.innerHTML = '<tr><td colspan="5" style="text-align:center;">No logs found.</td></tr>';
      return;
    }

    logs.forEach(l => {
      const tr = document.createElement("tr");
      const dateStr = new Date(l.timestamp).toLocaleString();
      tr.innerHTML = `
        <td>${l.id}</td>
        <td style="color:#aaa; font-size:0.85rem;">${dateStr}</td>
        <td style="font-weight:600;">${l.admin_email}</td>
        <td style="color:#10b981;">${l.action}</td>
        <td>${l.target || '-'}</td>
      `;
      tableBody.appendChild(tr);
    });

  } catch (e) {
    console.error(e);
    tableBody.innerHTML = '<tr><td colspan="5" style="text-align:center;">Error loading logs</td></tr>';
  }
}

async function promoteUser(userId, email) {
  if (!confirm(`Promote ${email} to Admin?`)) return;

  try {
    const res = await apiFetch("/admin/promote", {
      method: "POST",
      body: JSON.stringify({ user_id: userId })
    });
    if (!res) return;

    const data = await res.json();
    alert(data.message);
    if (res.ok) {
      loadAdminUsers();
      loadAdmins(); // in case open
    }
  } catch (e) {
    console.error(e);
    alert("Network Error");
  }
}

async function revokeAdmin(userId, email) {
  if (!confirm(`Revoke Admin privileges from ${email}?`)) return;

  try {
    const res = await apiFetch("/admin/revoke", {
      method: "POST",
      body: JSON.stringify({ user_id: userId })
    });
    if (!res) return;

    const data = await res.json();
    alert(data.message);
    if (res.ok) {
      loadAdmins();
    }
  } catch (e) {
    console.error(e);
    alert("Network Error");
  }
}

// Global Exports
window.revokeAdmin = revokeAdmin;
window.promoteUser = promoteUser;
// window.closePosition = closePosition; // Function not defined

/* ---------- ADMIN BUTTONS LOGIC ---------- */
async function confirmDeleteUser(userId, userEmail) {
  if (!confirm(`Are you sure you want to remove user ${userEmail}? This action cannot be undone.`)) {
    return;
  }

  // Fix: Use correct auth function
  const token = requireAuth();
  if (!token) return;

  try {
    // API endpoint call
    const res = await apiFetch(`/admin/users/${userId}`, {
      method: "DELETE"
    });
    if (!res) return;

    const data = await res.json();

    if (res.ok) {
      alert("User removed successfully.");
      loadAdminUsers(); // Refresh table
    } else {
      alert(data.message || "Failed to remove user");
    }
  } catch (e) {
    console.error(e);
    alert("Network error");
  }
}
window.confirmDeleteUser = confirmDeleteUser;


/* ---------- SYSTEM REPORT ---------- */
var userGrowthChartCtx = null;
var activityChartCtx = null;

async function loadSystemReport() {
  const token = localStorage.getItem("token");
  if (!token) return;

  try {
    const res = await apiFetch("/admin/system-stats");
    if (!res) return;

    if (!res.ok) throw new Error(`Status: ${res.status}`);
    const data = await res.json();

    console.log("System Stats Data:", data);

    // Update Metrics
    const usersEl = document.getElementById("rep-total-users");
    const msgsEl = document.getElementById("rep-total-msgs");
    if (usersEl) usersEl.textContent = data.total_users;
    if (msgsEl) msgsEl.textContent = data.total_messages;

    // Render Charts
    setTimeout(() => renderSystemCharts(data), 100);

  } catch (error) {
    console.error("Error loading system report:", error);
  }
}

function renderSystemCharts(data) {
  if (typeof Chart === 'undefined') {
    console.error("Chart.js not loaded");
    return;
  }

  const canvas1 = document.getElementById('userGrowthChart');
  const canvas2 = document.getElementById('activityChart');

  if (!canvas1 || !canvas2) {
    console.error("Chart canvas elements not found");
    return;
  }

  // Ensure fresh start
  if (userGrowthChartCtx instanceof Chart) {
    userGrowthChartCtx.destroy();
  }
  if (activityChartCtx instanceof Chart) {
    activityChartCtx.destroy();
  }

  // 1. User Growth (Line)
  const users = Number(data.total_users) || 0;

  userGrowthChartCtx = new Chart(canvas1, {
    type: 'line',
    data: {
      labels: getLast6Months(),
      datasets: [{
        label: 'Total Users',
        data: generateMockGrowthData(users),
        borderColor: '#6366f1',
        backgroundColor: 'rgba(99, 102, 241, 0.1)',
        fill: true,
        tension: 0.4
      }]
    },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      plugins: {
        legend: { labels: { color: '#94a3b8' } }
      },
      scales: {
        y: {
          beginAtZero: true,
          grid: { color: 'rgba(255,255,255,0.05)' },
          ticks: { color: '#94a3b8', precision: 0 }
        },
        x: {
          grid: { display: false },
          ticks: { color: '#94a3b8' }
        }
      }
    }
  });

  // 2. Platform Activity (Doughnut)
  const tracked = Number(data.total_stocks_tracked) || 0;
  const msgs = Number(data.total_messages) || 0;

  activityChartCtx = new Chart(canvas2, {
    type: 'doughnut',
    data: {
      labels: ['Users', 'Stocks', 'Messages'],
      datasets: [{
        data: [users, tracked, msgs],
        backgroundColor: ['#6366f1', '#10b981', '#ec4899'],
        borderWidth: 0,
        hoverOffset: 10
      }]
    },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      plugins: {
        legend: {
          position: 'bottom',
          labels: { color: '#94a3b8', padding: 20 }
        }
      },
      layout: {
        padding: 10
      }
    }
  });

  function getLast6Months() {
    const months = [];
    const date = new Date();
    for (let i = 5; i >= 0; i--) {
      const d = new Date(date.getFullYear(), date.getMonth() - i, 1);
      months.push(d.toLocaleString('default', { month: 'short' }));
    }
    return months;
  }

  function generateMockGrowthData(finalTotal) {
    if (finalTotal === 0) return [0, 0, 0, 0, 0, 0];
    const mockData = [];
    for (let i = 0; i < 5; i++) {
      const ratio = (i + 1) / 7;
      mockData.push(Math.floor(finalTotal * ratio));
    }
    mockData.push(finalTotal);
    return mockData;
  }
}

function initAdminButtons() {
  /* ---------- EXISTING INIT CODE ---------- */
  // Show Logs tab if Super Admin
  const userEmail = localStorage.getItem("user_email");
  if (userEmail === '40tarun02@gmail.com') {
    const logsBtn = document.getElementById("nav-logs-btn");
    if (logsBtn) logsBtn.style.display = "inline-block";
  }

  const removeUserBtn = document.getElementById("remove-user-btn");
  if (removeUserBtn) {
    removeUserBtn.addEventListener("click", () => {
      const id = prompt("Enter User ID to remove (or use the trash icons in the table):");
      if (id) {
        confirmDeleteUser(id, "ID: " + id);
      }
    });
  }

  const exportBtn = document.querySelector(".toolbar-actions button:nth-child(3)");
  if (exportBtn && exportBtn.textContent.includes("Export")) {
    exportBtn.addEventListener("click", exportUsersToCSV);
  }

  const allBtn = document.querySelector(".toolbar-actions button:nth-child(1)");
  const adminBtn = document.querySelector(".toolbar-actions button:nth-child(2)");

  if (allBtn && adminBtn) {
    allBtn.addEventListener("click", () => {
      filterByRole('all');
      allBtn.classList.add("filter-active");
      adminBtn.classList.remove("filter-active");
    });

    adminBtn.addEventListener("click", () => {
      filterByRole('admin');
      adminBtn.classList.add("filter-active");
      allBtn.classList.remove("filter-active");
    });
  }
}

function filterByRole(role) {
  const tbody = document.getElementById("users-table-body");
  if (!tbody) return;
  const rows = tbody.querySelectorAll("tr");

  rows.forEach(row => {
    // Role is in last column (index 6)
    const roleCell = row.cells[6];
    if (!roleCell) return;
    const roleText = roleCell.textContent.toLowerCase();

    if (role === 'all') {
      row.style.display = "";
    } else if (role === 'admin') {
      row.style.display = roleText.includes("admin") ? "" : "none";
    }
  });
}

function exportUsersToCSV() {
  const tbody = document.getElementById("users-table-body");
  if (!tbody) return;

  let csv = [];
  // Header
  csv.push(["ID", "Name", "Email", "Phone", "DOB", "Profession", "Role"].join(","));

  const rows = tbody.querySelectorAll("tr");
  rows.forEach(row => {
    if (row.style.display === "none") return; // Export only visible? Or all? Usually visible feels more intuitive if filtered. Let's do visible.

    const cols = row.querySelectorAll("td");
    let rowData = [];
    cols.forEach(col => rowData.push('"' + col.innerText + '"'));
    csv.push(rowData.join(","));
  });

  const csvFile = new Blob([csv.join("\n")], { type: "text/csv" });
  const downloadLink = document.createElement("a");
  downloadLink.download = "users_export.csv";
  downloadLink.href = window.URL.createObjectURL(csvFile);
  downloadLink.style.display = "none";
  document.body.appendChild(downloadLink);
  downloadLink.click();
  document.body.removeChild(downloadLink);
}

// Call initButtons when on admin page
if (window.location.pathname.endsWith("admin.html")) {
  // We already have loadAdminUsers running.
  // We can init buttons immediately as they are static in HTML
  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", initAdminButtons);
  } else {
    initAdminButtons();
  }
}

async function resetBalance() {
  if (!confirm("Are you sure you want to reset your wallet balance to $100,000.00? This cannot be undone.")) return;

  const token = localStorage.getItem("token");
  if (!token) { alert("Please login"); return; }

  try {
    const res = await apiFetch("/wallet/reset", {
      method: "POST"
    });
    if (!res) return;

    const data = await res.json();
    if (res.ok) {
      alert("Balance reset successfully!");
      // Update local storage and UI
      localStorage.setItem("wallet_balance", data.new_balance);

      const els = document.querySelectorAll("#wallet-balance, #page-cash");
      els.forEach(el => el.textContent = `$${data.new_balance.toFixed(2)}`);

      // Reload if on trade page to refresh validation logic
      if (window.location.pathname.endsWith("trade.html")) {
        location.reload();
      }
    } else {
      alert(data.message || "Failed to reset");
    }
  } catch (e) {
    console.error(e);
    alert("Network Error");
  }
}




/* ---------- SEARCH BAR & URL PARAMS LOGIC ---------- */
document.addEventListener('DOMContentLoaded', () => {
  const globalSearch = document.getElementById('global-search');
  const dashboardSymbolInput = document.getElementById('symbol');

  // 1. Handle Global Search input (Enter key)
  if (globalSearch) {
    globalSearch.addEventListener('keypress', (e) => {
      if (e.key === 'Enter') {
        e.preventDefault();
        const symbol = globalSearch.value.trim().toUpperCase();
        if (symbol) {
          if (dashboardSymbolInput) {
            // On Dashboard: Update symbol input and Load
            dashboardSymbolInput.value = symbol;
            if (typeof loadHistory === 'function') {
              loadHistory();
            }
          } else {
            // On other pages: Redirect to dashboard
            window.location.href = 'dashboard.html?symbol=' + encodeURIComponent(symbol);
          }
        }
      }
    });
  }

  // 2. Handle URL Query Params (e.g. ?symbol=AAPL)
  const urlParams = new URLSearchParams(window.location.search);
  const symbolParam = urlParams.get('symbol');

  if (symbolParam && dashboardSymbolInput) {
    // Auto-load if on dashboard
    const sym = symbolParam.trim().toUpperCase();
    dashboardSymbolInput.value = sym;
    if (globalSearch) globalSearch.value = sym;

    // Short delay to ensure other inits are done
    setTimeout(() => {
      if (typeof loadHistory === 'function') {
        loadHistory();
      }
    }, 500);
  }
});


/* ---------- PREDICTION INTERVAL TABS ---------- */
document.addEventListener('DOMContentLoaded', () => {
  const intervalBtns = document.querySelectorAll('#predict-interval-group .interval-btn');
  if (intervalBtns.length > 0) {
    intervalBtns.forEach(btn => {
      btn.addEventListener('click', () => {
        // Remove active from all
        intervalBtns.forEach(b => b.classList.remove('active'));
        // Add active to clicked
        btn.classList.add('active');
      });
    });
  }
});


/* =========================================
   NEW TRADE PAGE LOGIC (PRO DASHBOARD)
   ========================================= */

let tradeChartInstance = null;
let currentTradeRange = '1d';

document.addEventListener('DOMContentLoaded', () => {
  // Check if we are on the Trade Page by looking for the chart container
  if (document.getElementById('trade-chart-container')) {
    initTradePage();
  }
});

// Global exports for trade.html inline handlers
window.setTradeChartRange = setTradeChartRange;
window.switchTradeTab = switchTradeTab;
window.executePageTrade = executePageTrade;
window.updatePageTradeTotal = updatePageTradeTotal;
window.setPageTradeMode = setPageTradeMode;
window.resetBalance = resetBalance;
window.fetchTradePageData = fetchTradePageData;

function setPageTradeMode(mode) {
  pageTradeMode = mode;
  const buyBtn = document.getElementById("page-tab-buy");
  const sellBtn = document.getElementById("page-tab-sell");
  const submitBtn = document.getElementById("page-submit-btn");

  if (mode === 'buy') {
    if (buyBtn) buyBtn.classList.add("active-buy");
    if (sellBtn) sellBtn.classList.remove("active-sell");
    if (submitBtn) {
      submitBtn.classList.remove("btn-sell");
      submitBtn.classList.add("btn-buy");
      submitBtn.textContent = "Place Buy Order";
    }
  } else {
    if (buyBtn) buyBtn.classList.remove("active-buy");
    if (sellBtn) sellBtn.classList.add("active-sell");
    if (submitBtn) {
      submitBtn.classList.remove("btn-buy");
      submitBtn.classList.add("btn-sell");
      submitBtn.textContent = "Place Sell Order";
    }
  }
  updatePageTradeTotal();
}

function updatePageTradeTotal() {
  const qtyInput = document.getElementById("page-quantity");
  const totalVal = document.getElementById("page-total");
  if (!qtyInput || !totalVal) return;

  const qty = parseFloat(qtyInput.value) || 0;
  const total = qty * pageCurrentPrice;

  const symbol = document.getElementById('page-symbol-display').textContent;
  const currencySymbol = getCurrencySymbol(symbol);
  totalVal.textContent = currencySymbol + total.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

async function loadTradePositions() {
  const tbody = document.getElementById("trade-positions-body");
  if (!tbody) return;

  try {
    const res = await apiFetch("/reports/portfolio");
    if (!res) return;
    const data = await res.json();
    const positions = data.positions || [];

    tbody.innerHTML = "";
    if (positions.length === 0) {
      tbody.innerHTML = '<tr><td colspan="6" style="text-align:center; color:#64748b;">No open positions</td></tr>';
      return;
    }

    positions.forEach(p => {
      const tr = document.createElement("tr");
      const pl = p.profit_loss || 0;
      const plClass = pl >= 0 ? "text-success" : "text-danger";

      const symbol = p.symbol;
      const cur = getCurrencySymbol(symbol);

      tr.innerHTML = `
        <td style="font-weight:600; color:#fff;">${p.symbol}</td>
        <td>${p.quantity}</td>
        <td>${cur}${Number(p.avg_price || 0).toFixed(2)}</td>
        <td>${cur}${Number(p.latest_price || 0).toFixed(2)}</td>
        <td class="${plClass}">${cur}${Number(p.profit_loss || 0).toFixed(2)}</td>
        <td>
          <button onclick="document.getElementById('trade-page-symbol').value='${p.symbol}'; fetchTradePageData('${p.symbol}'); setPageTradeMode('sell');" 
                  style="background:rgba(239,68,68,0.1); color:#ef4444; border:1px solid rgba(239,68,68,0.2); border-radius:4px; padding:2px 8px; font-size:0.75rem; cursor:pointer;">
            SELL
          </button>
        </td>
      `;
      tbody.appendChild(tr);
    });
  } catch (e) {
    console.error("Load Positions Error:", e);
    tbody.innerHTML = '<tr><td colspan="6" style="text-align:center; color:#ef4444;">Error loading</td></tr>';
  }
}

async function loadTradeHistory() {
  const tbody = document.getElementById("trade-history-body");
  if (!tbody) return;

  try {
    const res = await apiFetch("/reports/transactions");
    if (!res) return;
    const data = await res.json();
    const txs = data.transactions || [];

    tbody.innerHTML = "";
    if (txs.length === 0) {
      tbody.innerHTML = '<tr><td colspan="6" style="text-align:center; color:#64748b;">No recent orders</td></tr>';
      return;
    }

    txs.forEach(t => {
      const tr = document.createElement("tr");
      const typeClass = t.type === 'BUY' ? "text-success" : "text-danger";
      const symbol = t.symbol;
      const cur = getCurrencySymbol(symbol);

      tr.innerHTML = `
        <td style="color:#64748b; font-size:0.8rem;">${new Date(t.timestamp).toLocaleDateString()}</td>
        <td style="font-weight:600;">${t.symbol}</td>
        <td class="${typeClass}" style="font-weight:600; font-size:0.8rem;">${t.type}</td>
        <td>${t.quantity}</td>
        <td>${cur}${Number(t.price || 0).toFixed(2)}</td>
        <td>${cur}${Number(t.total_amount || 0).toFixed(2)}</td>
      `;
      tbody.appendChild(tr);
    });
  } catch (e) {
    console.error("Load History Error:", e);
    tbody.innerHTML = '<tr><td colspan="6" style="text-align:center; color:#ef4444;">Error loading</td></tr>';
  }
}

function initTradePage() {
  console.log('Initializing Trade Page...');

  // Initialize empty chart
  initTradeChart();

  // Set default mode
  setPageTradeMode('buy');

  // Load initial data if symbol is present
  const symbolInput = document.getElementById('trade-page-symbol');
  if (symbolInput && symbolInput.value) {
    fetchTradePageData(symbolInput.value);
  }

  // Hook up 'LOAD' button
  const fetchBtn = document.getElementById('fetch-price-btn');
  if (fetchBtn) {
    fetchBtn.addEventListener('click', () => {
      const sym = symbolInput.value.trim().toUpperCase();
      if (sym) fetchTradePageData(sym);
    });
  }

  // Load Tabs Data
  loadTradePositions();
  loadTradeHistory();
}

function fetchTradePageData(symbol) {
  // Show Interface / Hide Empty State
  const emptyState = document.getElementById('trade-empty-state');
  const interfaceDiv = document.getElementById('trade-interface');
  if (emptyState) emptyState.style.display = 'none';
  if (interfaceDiv) interfaceDiv.style.display = 'block';

  // 1. Update Market Data Display
  fetchStockPriceForTrade(symbol);

  // 2. Load Chart
  loadTradeChart(symbol, currentTradeRange);

  // 3. Update Title
  const chartTitle = document.getElementById('chart-title');
  if (chartTitle) chartTitle.textContent = `Price Chart: ${symbol}`;
}

async function fetchStockPriceForTrade(symbol) {
  const token = localStorage.getItem('token');
  if (!token) return;

  try {
    const res = await apiFetch(`/stocks/${symbol}/quote`);
    if (!res) return;
    if (res.ok) {
      const data = await res.json();
      pageCurrentPrice = data.price;

      // Update displays
      document.getElementById('page-symbol-display').textContent = symbol;
      const cur = getCurrencySymbol(symbol);
      document.getElementById('page-price-display').textContent = cur + pageCurrentPrice.toFixed(2);

      // Reset Quantity
      const qtyInput = document.getElementById("page-quantity");
      if (qtyInput) qtyInput.value = 1;

      // Update Total
      if (typeof updatePageTradeTotal === 'function') {
        updatePageTradeTotal();
      }

      // Fetch Wallet & Holdings
      if (typeof fetchPageWalletAndHoldings === 'function') {
        fetchPageWalletAndHoldings(symbol);
      }
    }
  } catch (e) { console.error('Trade Price Error:', e); }
}

/* ---------- CHART LOGIC ---------- */

function initTradeChart() {
  const options = {
    series: [],
    chart: {
      type: 'area',
      height: 350,
      background: 'transparent',
      toolbar: { show: false },
      animations: { enabled: true }
    },
    colors: ['#2dd4bf'],
    stroke: { curve: 'smooth', width: 2 },
    fill: {
      type: 'gradient',
      gradient: {
        shadeIntensity: 1,
        opacityFrom: 0.4,
        opacityTo: 0.05,
        stops: [0, 90, 100]
      }
    },
    dataLabels: { enabled: false },
    xaxis: {
      type: 'datetime',
      tooltip: { enabled: false },
      axisBorder: { show: false },
      axisTicks: { show: false },
      labels: { style: { colors: '#94a3b8' } }
    },
    yaxis: {
      labels: {
        style: { colors: '#94a3b8' },
        formatter: (val) => val.toFixed(2)
      }
    },
    grid: {
      borderColor: '#334155',
      strokeDashArray: 4
    },
    theme: { mode: 'dark' }
  };

  const container = document.querySelector('#trade-chart-container');
  if (container) {
    tradeChartInstance = new ApexCharts(container, options);
    tradeChartInstance.render();
  }
}

async function loadTradeChart(symbol, range) {
  if (!symbol || !tradeChartInstance) return;

  const token = localStorage.getItem('token');
  if (!token) return;

  try {
    const res = await apiFetch(`/stocks/${symbol}/history?period=${range}`);
    if (!res) return;

    if (!res.ok) throw new Error('Chart data fetch failed');

    const json = await res.json();
    const prices = json.prices;

    if (!prices || prices.length === 0) {
      console.warn('No data for chart');
      return;
    }

    const seriesData = prices.map(p => {
      return [new Date(p.date).getTime(), p.close];
    });

    tradeChartInstance.updateOptions({
      series: [{ name: symbol, data: seriesData }]
    });

  } catch (e) {
    console.error('Render Trade Chart Error:', e);
  }
}

function setTradeChartRange(range) {
  currentTradeRange = range;

  // UI Update
  document.querySelectorAll('.chart-controls .t-btn').forEach(b => b.classList.remove('active'));
  const activeBtn = document.querySelector(`.chart-controls .t-btn[data-range="${range}"]`);
  if (activeBtn) activeBtn.classList.add('active');

  // Refresh Data
  const symbol = document.getElementById('trade-page-symbol').value || document.getElementById('page-symbol-display').textContent;
  if (symbol && symbol !== '---') {
    loadTradeChart(symbol, range);
  }
}

/* ---------- TABS LOGIC ---------- */

function switchTradeTab(tabName) {
  // 1. Tabs UI
  const btns = document.querySelectorAll('.data-tables-section .tab-btn');
  btns.forEach(b => b.classList.remove('active'));

  if (tabName === 'positions' && btns.length > 0) btns[0].classList.add('active');
  else if (tabName === 'history' && btns.length > 1) btns[1].classList.add('active');
  else if (tabName === 'backtest' && btns.length > 2) btns[2].classList.add('active');

  // 2. Content UI
  document.querySelectorAll('.data-tables-section .tab-content').forEach(c => {
    c.style.display = 'none';
  });
  const content = document.getElementById(`tab-content-${tabName}`);
  if (content) content.style.display = 'block';

  // 3. Load Data
  if (tabName === 'positions') loadTradePositions();
  else if (tabName === 'history') loadTradeHistory();
  // backtest doesn't auto-load, user must click run
}

/* =========================================
   PHASE 3: MARKET INTELLIGENCE & ANALYTICS
   ========================================= */

async function fetchMarketIntell() {
  console.log("Fetching Market Intelligence data...");

  // 1. Gainers / Losers
  try {
    const glBar = document.getElementById("market-gl-bar");
    const glContent = document.getElementById("market-gl-content");
    if (glBar && glContent) {
      glBar.style.display = "flex"; // Fix: use "flex" to preserve CSS flex layout
      const res = await apiFetch("/market/gainers-losers");
      if (res && res.ok) {
        const data = await res.json();
        let html = "";

        // Render Gainers
        data.gainers.forEach(g => {
          const cur = getCurrencySymbol(g.symbol);
          html += `<span class="ticker-item"><span class="ticker-label">${g.symbol}</span> <span class="ticker-value up">${cur}${g.price.toFixed(2)} (▲ ${g.change_pct.toFixed(2)}%)</span></span><span class="ticker-sep">|</span>`;
        });

        // Render Losers
        data.losers.forEach(l => {
          const cur = getCurrencySymbol(l.symbol);
          html += `<span class="ticker-item"><span class="ticker-label">${l.symbol}</span> <span class="ticker-value down">${cur}${l.price.toFixed(2)} (▼ ${Math.abs(l.change_pct).toFixed(2)}%)</span></span><span class="ticker-sep">|</span>`;
        });

        // Set HTML to marquee content with modern animation structure
        // Wrapping both sets of items in one .ticker div ensures they stay on one line.
        // Increased animation duration via inline style to 60s for a slower, more readable scroll.
        glContent.innerHTML = `
          <div class="ticker-anim-container" style="animation-duration: 100s;">
            <div class="ticker">
              ${html}
              ${html}
            </div>
          </div>
        `;
      } else {
        glBar.style.display = "none";
      }
    }
  } catch (e) {
    console.error("Gainers/Losers Fetch Error:", e);
    const glBar = document.getElementById("market-gl-bar");
    if (glBar) glBar.style.display = "none";
  }

  // 2. Sector Heatmap
  try {
    const heatmapContent = document.getElementById("sector-heatmap-content");
    if (heatmapContent) {
      const res = await apiFetch("/market/sector-heatmap");
      if (res && res.ok) {
        const data = await res.json();
        const sectors = data.sectors || {};
        let count = 0;
        heatmapContent.innerHTML = "";

        for (const [sector, perf] of Object.entries(sectors)) {
          count++;
          const val = parseFloat(perf);
          const colorClass = val >= 0 ? "bg-success-dim text-success" : "bg-danger-dim text-danger";
          const sign = val >= 0 ? "+" : "";

          heatmapContent.innerHTML += `
            <div class="sector-block ${colorClass}" style="padding: 0.8rem; border-radius: 6px; text-align: center; border: 1px solid rgba(255,255,255,0.05);">
              <div style="font-size: 0.8rem; font-weight: 600; margin-bottom: 0.2rem; color: #cbd5e1;">${sector}</div>
              <div style="font-size: 1.1rem; font-weight: 700;">${sign}${val.toFixed(2)}%</div>
            </div>
          `;
        }

        if (count === 0) {
          heatmapContent.innerHTML = '<span class="text-muted">No sector data available.</span>';
        }
      } else {
        heatmapContent.innerHTML = '<span class="text-danger">Failed to load heatmap.</span>';
      }
    }
  } catch (e) {
    console.error("Sector Heatmap Error:", e);
    const heatmapContent = document.getElementById("sector-heatmap-content");
    if (heatmapContent) heatmapContent.innerHTML = '<span class="text-danger">Error loading heatmap.</span>';
  }

  // 3. Unusual Volume
  try {
    const volumeList = document.getElementById("unusual-volume-list");
    if (volumeList) {
      const res = await apiFetch("/market/unusual-volume");
      if (res && res.ok) {
        const data = await res.json();
        const alerts = data.alerts || [];
        volumeList.innerHTML = "";

        if (alerts.length === 0) {
          volumeList.innerHTML = '<li class="text-muted">No unusual volume detected.</li>';
        } else {
          alerts.forEach(a => {
            volumeList.innerHTML += `
              <li style="display: flex; justify-content: space-between; align-items: center; padding: 0.5rem; background: rgba(255,255,255,0.02); border-radius: 6px; margin-bottom: 0.5rem;">
                <span style="font-weight: 600; color: #fff;">${a.symbol}</span>
                <span style="display: flex; align-items: center; gap: 0.5rem;">
                  <span style="font-size: 0.8rem; color: #94a3b8;">Vol Ratio:</span>
                  <span class="text-warning" style="font-weight: 700; display: flex; align-items: center; gap: 0.2rem;">
                    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M22 12h-4l-3 9L9 3l-3 9H2"/></svg>
                    ${(a.ratio || 0).toFixed(1)}x
                  </span>
                </span>
              </li>
            `;
          });
        }
      } else {
        volumeList.innerHTML = '<li class="text-danger">Failed to load volume alerts.</li>';
      }
    }
  } catch (e) {
    console.error("Unusual Volume Error:", e);
    const volumeList = document.getElementById("unusual-volume-list");
    if (volumeList) volumeList.innerHTML = '<li class="text-danger">Error loading alerts.</li>';
  }
}

async function renderPortfolioAnalytics() {
  console.log("Fetching Portfolio Analytics...");
  const panel = document.getElementById("portfolio-analytics-panel");
  if (!panel) return;

  const token = requireAuth();
  if (!token) return;

  try {
    const res = await apiFetch("/portfolio/analytics");
    if (res && res.ok) {
      const data = await res.json();

      // If portfolio is empty, hide analytics panel
      if (!data.allocation || data.allocation.length === 0) {
        panel.style.display = "none";
        return;
      }

      panel.style.display = "grid"; // Make it visible

      // Update Advanced Metrics
      const bestEl = document.getElementById("best-performer");
      const bestPl = document.getElementById("best-pl");
      if (data.best_performer && bestEl && bestPl) {
        bestEl.textContent = data.best_performer.symbol || "-";
        const cur = getCurrencySymbol(data.best_performer.symbol);
        const val = data.best_performer.profit_loss !== undefined ? data.best_performer.profit_loss : (data.best_performer.pl || 0);
        bestPl.textContent = cur + val.toFixed(2);
      }

      const worstEl = document.getElementById("worst-performer");
      const worstPl = document.getElementById("worst-pl");
      if (data.worst_performer && worstEl && worstPl) {
        worstEl.textContent = data.worst_performer.symbol || "-";
        const cur = getCurrencySymbol(data.worst_performer.symbol);
        const val = data.worst_performer.profit_loss !== undefined ? data.worst_performer.profit_loss : (data.worst_performer.pl || 0);
        worstPl.textContent = cur + val.toFixed(2);
      }

      const divScore = document.getElementById("diversity-score");
      if (divScore) divScore.textContent = data.diversity_score + '/100';

      const totPl = document.getElementById("total-pl-advanced");
      if (totPl) {
        const pl = data.total_profit_loss || 0;
        totPl.textContent = '₹' + pl.toFixed(2);
        totPl.className = "ds-stat-value " + (pl >= 0 ? "text-success" : "text-danger");
      }

      // Render Pie Chart
      const pieContainer = document.querySelector("#portfolio-pie-chart");
      if (pieContainer) {
        pieContainer.innerHTML = "";

        const seriesData = [];
        const labelsData = [];
        data.allocation.forEach(a => {
          seriesData.push(a.value);
          labelsData.push(a.symbol);
        });

        const options = {
          series: seriesData,
          labels: labelsData,
          chart: {
            type: 'donut',
            height: 250,
            background: 'transparent',
            animations: { enabled: true }
          },
          theme: { mode: 'dark' },
          plotOptions: {
            pie: {
              donut: {
                size: '65%',
                labels: {
                  show: true,
                  name: { show: true },
                  value: {
                    show: true,
                    formatter: function (val) {
                      return "₹" + parseFloat(val).toFixed(2);
                    }
                  },
                  total: {
                    show: true,
                    showAlways: true,
                    label: 'Total Value',
                    formatter: function (w) {
                      const total = w.globals.seriesTotals.reduce((a, b) => a + b, 0);
                      return "₹" + total.toFixed(2);
                    }
                  }
                }
              }
            }
          },
          stroke: { show: false },
          dataLabels: { enabled: false },
          legend: { position: 'right' }
        };

        const chart = new ApexCharts(pieContainer, options);
        chart.render();
      }

    } else {
      console.error("Failed to load portfolio analytics");
    }
  } catch (e) {
    console.error("Portfolio Analytics Fetch Error:", e);
  }
}

/* ---------- STRATEGY & FINANCIAL MODELING (PHASE 4) ---------- */
async function fetchValuation(symbol) {
  const panel = document.getElementById("stock-valuation");
  const content = document.getElementById("valuation-content");
  if (!panel || !content) return;

  panel.style.display = "block";
  content.innerHTML = '<span class="loading-mini">Calculating Intrinsic Value...</span>';

  try {
    const res = await apiFetch(`/valuation/${symbol}`);
    if (!res || !res.ok) {
      content.innerHTML = '<span style="color:#e74c3c;">Valuation unavailable.</span>';
      return;
    }
    const data = await res.json();

    if (data.data_available === false) {
      content.innerHTML = `<span style="color:#b2bec3; font-style:italic;">${data.message || 'Fundamental data unavailable for this ticker.'}</span>`;
      return;
    }

    const currPrice = data.current_price;
    const intValue = data.intrinsic_value;
    const color = data.sentiment === "Undervalued" ? "#00b894" : "#d63031";
    const currencySymbol = typeof getCurrencySymbol === 'function' ? getCurrencySymbol(symbol) : (symbol.endsWith('.NS') || symbol.endsWith('.BO') ? '₹' : '$');

    content.innerHTML = `
      <div style="display:flex; justify-content:space-between;">
        <span style="color:#b2bec3;">Current Price:</span>
        <span style="font-weight:bold;">${currencySymbol}${currPrice.toFixed(2)}</span>
      </div>
      <div style="display:flex; justify-content:space-between;">
        <span style="color:#b2bec3;">Intrinsic Value (DCF):</span>
        <span style="font-weight:bold; color:${color};">${currencySymbol}${intValue.toFixed(2)}</span>
      </div>
      <div style="display:flex; justify-content:space-between;">
        <span style="color:#b2bec3;">Safety Margin:</span>
        <span style="font-weight:bold; color:${color};">${data.margin_of_safety.toFixed(2)}%</span>
      </div>
      <div style="text-align:right; margin-top:5px; font-weight:bold; color:${color};">
        ${data.sentiment}
      </div>
    `;
  } catch (e) {
    content.innerHTML = '<span style="color:#e74c3c;">Error fetching valuation.</span>';
  }
}

// Predefined sector mapping for quick peer suggestions
const TICKER_SECTORS = {
  "Tech": ["AAPL", "MSFT", "GOOGL", "AMZN", "META", "NVDA", "AMD", "NFLX"],
  "Financial": ["PYPL", "HDFCBANK.NS", "ICICIBANK.NS", "SBIN.NS", "BAJFINANCE.NS", "KOTAKBANK.NS", "AXISBANK.NS", "LICI.NS"],
  "IT Services": ["TCS.NS", "INFY.NS"],
  "Consumer": ["ITC.NS", "HINDUNILVR.NS", "ASIANPAINT.NS"],
  "Auto": ["TSLA", "TATAMOTORS.NS"],
  "Industrial": ["LT.NS"],
  "Telecom": ["BHARTIARTL.NS"],
  "Energy": ["RELIANCE.NS"]
};

function suggestPeers() {
  const input = document.getElementById("compare-symbols");
  if (!input) return;

  let val = input.value.trim().toUpperCase().replace(/,$/, '');
  let baseSymbol = "";

  if (val) {
    // Take the first typed symbol if multiple exist
    const symbols = val.split(",").map(s => s.trim()).filter(s => s.length > 0);
    baseSymbol = symbols[0];
  } else if (currentSymbol) {
    // Fall back to the active page symbol
    baseSymbol = currentSymbol.toUpperCase();
  } else {
    showPopup("Please type a base stock symbol first (e.g., AAPL).");
    return;
  }

  // Find which sector the baseSymbol belongs to
  let targetSector = "";
  for (const [sector, stocks] of Object.entries(TICKER_SECTORS)) {
    if (stocks.includes(baseSymbol)) {
      targetSector = sector;
      break;
    }
  }

  if (!targetSector) {
    showPopup(`No predefined peers found for ${baseSymbol}. Try a major Tech or Indian stock.`);
    // Still set input to the base symbol just to be safe
    input.value = baseSymbol;
    return;
  }

  // Get other stocks in the same sector
  let peers = TICKER_SECTORS[targetSector].filter(s => s !== baseSymbol);

  // Shuffle peers to pick 2 random ones
  peers = peers.sort(() => 0.5 - Math.random());
  const selectedPeers = peers.slice(0, 2);

  input.value = [baseSymbol, ...selectedPeers].join(", ");
}

async function compareStocks() {
  const input = document.getElementById("compare-symbols");
  const container = document.getElementById("compare-results");
  const tableContainer = document.getElementById("compare-table-container");

  if (!input || !container || !tableContainer) return;

  const rawSymbols = input.value;
  const symbols = rawSymbols.split(",").map(s => s.trim().toUpperCase()).filter(s => s.length > 0);

  if (symbols.length < 2) {
    showPopup("Please enter at least 2 symbols to compare.");
    return;
  }

  container.style.display = "flex";
  tableContainer.innerHTML = '<span class="loading-mini">Fetching comparison data...</span>';

  try {
    const res = await apiFetch("/market/compare", {
      method: "POST",
      body: JSON.stringify({ symbols })
    });

    if (!res || !res.ok) {
      tableContainer.innerHTML = '<span style="color:#e74c3c;">Comparison failed.</span>';
      return;
    }

    const data = await res.json();
    const comparisons = data.comparison;

    let html = '<table class="ds-table" style="width:100%; text-align:left;">';
    html += '<thead><tr><th>Metric</th>';
    comparisons.forEach(c => { html += `<th>${c.symbol}</th>`; });
    html += '</tr></thead><tbody>';

    const rows = [
      { label: "Name", key: "name", format: (v, c) => v },
      { label: "Market Cap", key: "market_cap", format: (v, c) => v ? `${getCurrencySymbol(c.symbol)}${(v / 1e9).toFixed(2)}B` : 'N/A' },
      { label: "P/E Ratio", key: "pe_ratio", format: (v, c) => v !== "N/A" ? parseFloat(v).toFixed(2) : "N/A" },
      { label: "Div Yield", key: "dividend_yield", format: (v, c) => v ? `${parseFloat(v).toFixed(2)}%` : "N/A" },
      { label: "Beta", key: "beta", format: (v, c) => v !== "N/A" ? parseFloat(v).toFixed(2) : "N/A" },
      {
        label: "Current Price", key: "chart", format: (v, c) => {
          if (!v || v.length === 0) return "N/A";
          const currentPrice = v[v.length - 1].price;
          const currSym = getCurrencySymbol(c.symbol);
          return `<span style="font-weight: 600; color: #fff;">${currSym}${currentPrice.toFixed(2)}</span>`;
        }
      },
      {
        label: "1mo Return", key: "chart", format: (v, c) => {
          if (!v || v.length === 0) return "N/A";
          const ret = v[v.length - 1].pct_change;
          const color = ret >= 0 ? "#00b894" : "#d63031";
          const sign = ret >= 0 ? "+" : "";
          return `<span style="color:${color}; font-weight: 500;">${sign}${ret}%</span>`;
        }
      }
    ];

    rows.forEach(r => {
      html += `<tr><td style="color:#b2bec3;">${r.label}</td>`;
      comparisons.forEach(c => {
        html += `<td>${r.format(c[r.key], c)}</td>`;
      });
      html += '</tr>';
    });

    html += '</tbody></table>';
    tableContainer.innerHTML = html;

  } catch (e) {
    tableContainer.innerHTML = '<span style="color:#e74c3c;">Error comparing stocks.</span>';
  }
}

async function openRebalanceModal() {
  const modal = document.getElementById("rebalance-modal");
  const loading = document.getElementById("rebalance-loading");
  const results = document.getElementById("rebalance-results");
  if (!modal || !loading || !results) return;

  modal.style.display = "flex";
  loading.style.display = "flex";
  results.style.display = "none";

  try {
    const res = await apiFetch("/portfolio/rebalance");
    if (!res || !res.ok) throw new Error("Rebalance failed");

    const data = await res.json();
    loading.style.display = "none";
    results.style.display = "flex";

    if (!data.rebalance_targets || data.rebalance_targets.length === 0) {
      results.innerHTML = `<p>${data.message || "Cannot calculate rebalance."}</p>`;
      return;
    }

    const defaultCur = data.rebalance_targets.length > 0 ? getCurrencySymbol(data.rebalance_targets[0].symbol) : '$';

    let html = `<p style="color:#b2bec3; font-size:0.9rem;">Total Value: <span style="color:#fff; font-weight:bold;">${defaultCur}${data.total_portfolio_value.toFixed(2)}</span></p>`;
    html += `<table class="ds-table" style="width:100%; text-align:left; font-size:0.85rem;">`;
    html += `<thead><tr><th>Symbol</th><th>Current %</th><th>Target %</th><th>Action</th><th>Amount</th></tr></thead><tbody>`;

    data.rebalance_targets.forEach(t => {
      let actionColor = t.action === "BUY" ? "#00b894" : (t.action === "SELL" ? "#d63031" : "#b2bec3");
      const rowCur = getCurrencySymbol(t.symbol);
      html += `<tr>
        <td>${t.symbol}</td>
        <td>${t.current_weight_pct.toFixed(2)}%</td>
        <td>${t.target_weight_pct.toFixed(2)}%</td>
        <td style="color:${actionColor}; font-weight:bold;">${t.action}</td>
        <td>${rowCur}${t.trade_value.toFixed(2)}</td>
      </tr>`;
    });

    html += `</tbody></table>`;
    html += `<p style="color:#b2bec3; font-size:0.8rem; text-align:right; margin-top:5px;">Method: ${data.methodology}</p>`;
    results.innerHTML = html;

  } catch (e) {
    loading.style.display = "none";
    results.style.display = "flex";
    results.innerHTML = `<p style="color:#e74c3c;">Error fetching optimal weights.</p>`;
  }
}

async function runBacktest() {
  const symbolInput = document.getElementById("trade-page-symbol"); // from trade.html Order Entry
  const symbol = symbolInput ? symbolInput.value.trim().toUpperCase() : "AAPL";

  if (!symbol) { showPopup("Please enter a symbol in the Order Entry first."); return; }

  const shortW = document.getElementById("bt-short").value;
  const longW = document.getElementById("bt-long").value;
  const cap = document.getElementById("bt-cap").value;

  const msg = document.getElementById("bt-msg");
  const results = document.getElementById("bt-results");

  msg.textContent = "Running backtest...";
  msg.className = "message";
  results.style.display = "none";

  try {
    const res = await apiFetch("/backtest", {
      method: "POST",
      body: JSON.stringify({ symbol, short_window: shortW, long_window: longW, initial_capital: cap })
    });

    if (!res || !res.ok) throw new Error("Backtest failed");

    const data = await res.json();
    msg.textContent = "";
    results.style.display = "block";

    const retEl = document.getElementById("bt-ret");
    const valEl = document.getElementById("bt-val");
    const tableBody = document.getElementById("bt-table");

    const ret = data.total_return_pct;
    retEl.textContent = ret.toFixed(2) + "%";
    retEl.style.color = ret >= 0 ? "#10b981" : "#ef4444";

    valEl.textContent = "$" + data.final_value.toFixed(2);

    let html = "";
    data.history.slice(-50).reverse().forEach(row => { // Show last 50 days (latest first)
      let sigText = row.signal === 1.0 ? "BUY" : (row.signal === -1.0 ? "SELL" : "HOLD");
      let sigColor = row.signal === 1.0 ? "#10b981" : (row.signal === -1.0 ? "#ef4444" : "#64748b");
      html += `<tr>
        <td>${row.date}</td>
        <td style="color:${sigColor}; font-weight:bold;">${sigText}</td>
        <td>$${row.price.toFixed(2)}</td>
        <td>$${row.portfolio_value.toFixed(2)}</td>
      </tr>`;
    });
    tableBody.innerHTML = html;

  } catch (e) {
    msg.textContent = e.message || "Error running backtest.";
    msg.className = "message error";
  }
}

/* =========================================
   PHASE 5: ADVANCED FEATURES LOGIC
   ========================================= */

// --- 1. AI Market Assistant ---
function toggleAIChat() {
  const widget = document.getElementById("ai-chat-widget");
  if (!widget) return;

  widget.classList.toggle("ai-chat-minimized");

  // Toggle body display based on minimized class
  const body = document.getElementById("ai-chat-body");
  if (body) {
    body.style.display = widget.classList.contains("ai-chat-minimized") ? "none" : "flex";
  }
}

function handleAIChatKey(e) {
  if (e.key === "Enter") sendAIChatMessage();
}

async function sendAIChatMessage() {
  const input = document.getElementById("ai-chat-input");
  const query = input.value.trim();
  if (!query) return;

  const container = document.getElementById("ai-chat-messages");

  // Append User Msg
  const userDiv = document.createElement("div");
  userDiv.className = "ai-msg user";
  userDiv.textContent = query;
  container.appendChild(userDiv);
  input.value = "";
  container.scrollTop = container.scrollHeight;

  // Loading bubble
  const botDiv = document.createElement("div");
  botDiv.className = "ai-msg bot";
  botDiv.textContent = "...";
  container.appendChild(botDiv);

  try {
    const res = await apiFetch("/ai/chat", {
      method: "POST",
      body: JSON.stringify({ query })
    });
    const data = await res.json();
    botDiv.textContent = data.response;
  } catch (e) {
    botDiv.textContent = "Sorry, I'm having trouble connecting right now.";
  }
  container.scrollTop = container.scrollHeight;
}

// --- 2. Fundamental Data Expansion ---
async function fetchDetailedFundamentals(symbol) {
  const container = document.getElementById("stock-fundamentals");
  const content = document.getElementById("fundamentals-content");
  if (!container || !content) return;

  container.style.display = "block";
  content.innerHTML = '<span class="loading-mini">Loading...</span>';

  try {
    const res = await apiFetch(`/stocks/${symbol}/fundamentals`);
    if (!res || !res.ok) throw new Error();
    const data = await res.json();

    const cur = getCurrencySymbol(symbol);
    const format = (val, isCur = false) => {
      if (val === null || val === undefined) return "N/A";
      if (typeof val === 'number') {
        if (val > 1e9) return (isCur ? cur : '') + (val / 1e9).toFixed(2) + "B";
        if (val > 1e6) return (isCur ? cur : '') + (val / 1e6).toFixed(2) + "M";
        return (isCur ? cur : '') + val.toLocaleString();
      }
      return val;
    };

    content.innerHTML = `
      <div class="fundamental-item"><span class="fundamental-label">Mkt Cap</span><span class="fundamental-value">${format(data.market_cap, true)}</span></div>
      <div class="fundamental-item"><span class="fundamental-label">P/E Ratio</span><span class="fundamental-value">${format(data.pe_ratio)}</span></div>
      <div class="fundamental-item"><span class="fundamental-label">Div Yield</span><span class="fundamental-value">${data.dividend_yield ? data.dividend_yield.toFixed(2) + '%' : '0%'}</span></div>
      <div class="fundamental-item"><span class="fundamental-label">Beta</span><span class="fundamental-value">${format(data.beta)}</span></div>
      <div class="fundamental-item"><span class="fundamental-label">EPS</span><span class="fundamental-value">${format(data.eps, true)}</span></div>
      <div class="fundamental-item"><span class="fundamental-label">52W High</span><span class="fundamental-value">${format(data['52w_high'], true)}</span></div>
      <div class="fundamental-item"><span class="fundamental-label">52W Low</span><span class="fundamental-value">${format(data['52w_low'], true)}</span></div>
      <div class="fundamental-item"><span class="fundamental-label">Margins</span><span class="fundamental-value">${data.profit_margins ? data.profit_margins.toFixed(2) + '%' : '0%'}</span></div>
    `;
  } catch (e) {
    container.style.display = "none";
  }
}



// Global exports
window.toggleAIChat = toggleAIChat;
window.sendAIChatMessage = sendAIChatMessage;
window.handleAIChatKey = handleAIChatKey;
window.toggleIndicator = toggleIndicator;

// --- 4. Price Alerts ---
function openAlertModal() {
  if (!currentSymbol) {
    alert("Please load a stock first.");
    return;
  }
  document.getElementById("alert-symbol-text").textContent = currentSymbol;
  document.getElementById("alertModal").style.display = "flex";
  loadActiveAlerts();
}

async function loadActiveAlerts() {
  const list = document.getElementById("active-alerts-list");
  if (!list) return;

  list.innerHTML = '<li>Loading...</li>';

  try {
    const res = await apiFetch("/alerts");
    const alerts = await res.json();

    list.innerHTML = "";
    if (alerts.length === 0) {
      list.innerHTML = '<li style="color:#64748b;">No active alerts</li>';
      return;
    }

    alerts.forEach(a => {
      const li = document.createElement("li");
      li.style.display = "flex";
      li.style.justifyContent = "space-between";
      li.style.alignItems = "center";
      li.style.padding = "5px 0";
      li.style.borderBottom = "1px solid rgba(255,255,255,0.05)";

      li.innerHTML = `
        <span><b>${a.symbol}</b> ${a.condition} ${a.target_price}</span>
        <button onclick="deleteAlert(${a.id})" style="background:none; border:none; color:#ff7675; cursor:pointer; font-size:1.2rem;">&times;</button>
      `;
      list.appendChild(li);
    });
  } catch (e) {
    list.innerHTML = '<li>Error loading alerts</li>';
  }
}

async function saveAlert() {
  const condition = document.getElementById("alert-condition").value;
  const price = document.getElementById("alert-price").value;

  if (!price) {
    alert("Please enter a target price.");
    return;
  }

  try {
    const res = await apiFetch("/alerts", {
      method: "POST",
      body: JSON.stringify({
        symbol: currentSymbol,
        condition: condition,
        target_price: parseFloat(price)
      })
    });

    if (res.ok) {
      alert("Alert set successfully!");
      document.getElementById("alert-price").value = "";
      loadActiveAlerts();
    } else {
      const data = await res.json();
      alert(data.message || "Failed to set alert.");
    }
  } catch (e) {
    alert("Network Error");
  }
}

async function deleteAlert(id) {
  if (!confirm("Remove this alert?")) return;

  try {
    const res = await apiFetch(`/alerts/${id}`, {
      method: "DELETE"
    });
    if (res.ok) loadActiveAlerts();
  } catch (e) {
    alert("Network Error");
  }
}

// Global exports
window.openAlertModal = openAlertModal;
window.saveAlert = saveAlert;
window.deleteAlert = deleteAlert;

/* ---------- IN-APP NOTIFICATIONS ---------- */
async function loadNotifications() {
  const token = localStorage.getItem("token");
  if (!token) return;
  try {
    const res = await apiFetch("/notifications");
    if (!res || !res.ok) return;
    const data = await res.json();
    const notifs = data.notifications || [];

    const unread = notifs.filter(n => !n.is_read);
    const badge = document.getElementById("notif-badge");
    if (badge) {
      if (unread.length > 0) {
        badge.textContent = unread.length;
        badge.style.display = 'block';
      } else {
        badge.style.display = 'none';
      }
    }

    const list = document.getElementById("notif-list");
    if (list) {
      if (notifs.length === 0) {
        list.innerHTML = '<li style="color:#94a3b8; text-align:center; padding:10px;">No notifications.</li>';
      } else {
        list.innerHTML = notifs.map(n => `
          <li style="padding: 10px; background: ${n.is_read ? 'transparent' : 'rgba(20, 184, 166, 0.1)'}; border: 1px solid ${n.is_read ? 'rgba(255,255,255,0.05)' : 'rgba(20, 184, 166, 0.3)'}; border-radius: 6px; cursor: pointer; transition: all 0.2s; margin-bottom: 5px;" onclick="markSingleNotifRead(${n.id}, event)">
            <div style="font-size: 0.8rem; color: #cbd5e1; margin-bottom: 4px;">${n.message}</div>
            <div style="font-size: 0.65rem; color: #64748b;">${n.created_at}</div>
          </li>
        `).join('');
      }
    }

    // Check if we need to show a toast for a brand new notification
    const lastCount = parseInt(sessionStorage.getItem("unread_notif_count") || "0");
    if (unread.length > lastCount) {
      // Trigger a chime and popup for the newest alert
      sounds.play('chime');
      showPopup(unread[0].message);
    }
    sessionStorage.setItem("unread_notif_count", unread.length.toString());

  } catch (e) { console.error("Error loading notifications:", e); }
}

function toggleNotifications(e) {
  if (e) e.stopPropagation();
  const dropdown = document.getElementById("notif-dropdown");
  if (dropdown) {
    if (dropdown.style.display === "none") {
      dropdown.style.display = "block";
      loadNotifications();
    } else {
      dropdown.style.display = "none";
    }
  }
}

async function markAllNotifsRead(e) {
  if (e) e.stopPropagation();
  try {
    const res = await apiFetch("/notifications/read", { method: "POST", body: JSON.stringify({}) });
    if (res && res.ok) loadNotifications();
  } catch (e) { console.error(e); }
}

async function markSingleNotifRead(id, e) {
  if (e) e.stopPropagation();
  try {
    const res = await apiFetch("/notifications/read", { method: "POST", body: JSON.stringify({ id }) });
    if (res && res.ok) loadNotifications();
  } catch (e) { console.error(e); }
}

// Close dropdown on outside click
document.addEventListener("click", () => {
  const dropdown = document.getElementById("notif-dropdown");
  if (dropdown && dropdown.style.display === "block") {
    dropdown.style.display = "none";
  }
});

// Start polling for notifications periodically
document.addEventListener("DOMContentLoaded", () => {
  if (window.location.pathname.includes("dashboard.html")) {
    loadNotifications();
    setInterval(loadNotifications, 10000); // Check every 10 seconds (faster for demo/testing)
  }
});

window.toggleNotifications = toggleNotifications;
window.markAllNotifsRead = markAllNotifsRead;
window.markSingleNotifRead = markSingleNotifRead;
