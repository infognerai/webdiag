const mainStylesheet = document.querySelector('link[data-main-style]');
let styleRetries = 0;
let styleRetryTimer = null;
const maxStyleRetries = 4;
const retryDelayMs = 1200;

const markStylesReady = () => {
  const styleFlag = getComputedStyle(document.documentElement)
    .getPropertyValue("--style-loaded")
    .trim();

  if (!styleFlag) {
    return false;
  }

  document.documentElement.classList.add("styles-ready");
  if (styleRetryTimer) {
    clearTimeout(styleRetryTimer);
    styleRetryTimer = null;
  }
  return true;
};

const ensureStylesheet = () => {
  if (markStylesReady()) {
    return;
  }

  const candidates = [];
  if (mainStylesheet) {
    const primaryHref = mainStylesheet.getAttribute("href");
    const fallbackHref = mainStylesheet.getAttribute("data-fallback-href");
    if (primaryHref) candidates.push(primaryHref);
    if (fallbackHref) candidates.push(fallbackHref);
  }
  candidates.push("/styles.css", "styles.css");

  const unique = Array.from(new Set(candidates.filter(Boolean)));
  const fallbackBase =
    unique.find((candidate) => candidate !== mainStylesheet?.getAttribute("href")) ||
    unique[0];

  if (!fallbackBase) {
    return;
  }

  const separator = fallbackBase.includes("?") ? "&" : "?";
  const fallbackHref = `${fallbackBase}${separator}fallback=${Date.now()}`;
  let fallbackLink = document.querySelector('link[data-style-fallback="true"]');

  if (!fallbackLink) {
    fallbackLink = document.createElement("link");
    fallbackLink.rel = "stylesheet";
    fallbackLink.setAttribute("data-style-fallback", "true");
    fallbackLink.addEventListener("load", markStylesReady);
    document.head.appendChild(fallbackLink);
  }

  if (fallbackLink.getAttribute("href") !== fallbackHref) {
    fallbackLink.setAttribute("href", fallbackHref);
  }

  if (styleRetries < maxStyleRetries) {
    styleRetries += 1;
    styleRetryTimer = window.setTimeout(ensureStylesheet, retryDelayMs);
  }
};

markStylesReady();

if (mainStylesheet) {
  mainStylesheet.addEventListener("load", markStylesReady);
  mainStylesheet.addEventListener("error", ensureStylesheet);
}

if (document.readyState === "complete") {
  ensureStylesheet();
} else {
  window.addEventListener("load", ensureStylesheet, { once: true });
  setTimeout(ensureStylesheet, 800);
}

const navToggle = document.querySelector(".nav-toggle");
const navCenter = document.querySelector(".nav-center");

if (navToggle && navCenter) {
  navToggle.addEventListener("click", () => {
    navCenter.classList.toggle("open");
    navToggle.setAttribute("aria-expanded", navCenter.classList.contains("open"));
    document.body.classList.toggle("menu-open", navCenter.classList.contains("open"));
  });

  // Cerrar menú al hacer clic en un enlace
  const navLinks = navCenter.querySelectorAll("a");
  navLinks.forEach((link) => {
    link.addEventListener("click", () => {
      navCenter.classList.remove("open");
      navToggle.setAttribute("aria-expanded", "false");
        document.body.classList.remove("menu-open");
    });
  });

  // Cerrar menú al hacer clic fuera
  document.addEventListener("click", (e) => {
    if (!navCenter.contains(e.target) && !navToggle.contains(e.target)) {
      navCenter.classList.remove("open");
      navToggle.setAttribute("aria-expanded", "false");
      document.body.classList.remove("menu-open");
    }
  });
}

const form = document.querySelector(".contact-form");
if (form) {
  const statusEl = form.querySelector(".form-status");
  const submitButton = form.querySelector('button[type="submit"]');

  const setStatus = (message, type) => {
    if (!statusEl) return;
    statusEl.textContent = message;
    statusEl.classList.remove("success", "error");
    if (type) statusEl.classList.add(type);
  };

  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    setStatus("Enviando mensaje...", null);
    if (submitButton) submitButton.disabled = true;

    const formData = new FormData(form);
    const payload = {
      name: String(formData.get("name") || "").trim(),
      email: String(formData.get("email") || "").trim(),
      details: String(formData.get("details") || "").trim(),
      urgency: String(formData.get("urgency") || "").trim(),
    };

    try {
      const response = await fetch("/api/contact", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });

      if (!response.ok) {
        throw new Error("send_failed");
      }

      setStatus("Formulario rellenado correctamente.", "success");
    form.reset();
    } catch (error) {
      setStatus("No se pudo enviar. Inténtalo de nuevo.", "error");
    } finally {
      if (submitButton) submitButton.disabled = false;
    }
  });
}

const cookieBanner = document.querySelector(".cookie-banner");
if (cookieBanner) {
  const storedConsent = localStorage.getItem("cookieConsent");
  if (storedConsent) {
    cookieBanner.hidden = true;
  } else {
    cookieBanner.hidden = false;
  }

  const acceptButton = cookieBanner.querySelector("[data-cookie-accept]");
  const declineButton = cookieBanner.querySelector("[data-cookie-decline]");

  const saveConsent = (value) => {
    localStorage.setItem("cookieConsent", value);
    cookieBanner.hidden = true;
  };

  if (acceptButton) {
    acceptButton.addEventListener("click", () => saveConsent("accepted"));
  }
  if (declineButton) {
    declineButton.addEventListener("click", () => saveConsent("declined"));
  }
}

const parallaxContainers = document.querySelectorAll("[data-parallax-container]");
const parallaxItems = document.querySelectorAll("[data-parallax]");

if (parallaxContainers.length && parallaxItems.length) {
  let ticking = false;

  const updateParallax = () => {
    parallaxContainers.forEach((container) => {
      const rect = container.getBoundingClientRect();
      const viewportHeight = window.innerHeight || 1;
      const progress = Math.min(
        1,
        Math.max(0, 1 - rect.top / (viewportHeight + rect.height))
      );

      parallaxItems.forEach((item) => {
        if (!container.contains(item)) {
          return;
        }
        const speed = Number(item.dataset.parallax) || 0;
        const offset = (progress - 0.5) * 200 * speed;
        item.style.transform = `translateY(${offset}px)`;
      });
    });
    ticking = false;
  };

  const onScroll = () => {
    if (!ticking) {
      window.requestAnimationFrame(updateParallax);
      ticking = true;
    }
  };

  window.addEventListener("scroll", onScroll, { passive: true });
  window.addEventListener("resize", onScroll);
  updateParallax();
}

const serviceItems = document.querySelectorAll(".service-item");
serviceItems.forEach((item) => {
  const trigger = item.querySelector(".service-trigger");
  const panel = item.querySelector(".service-panel");
  if (!trigger || !panel) return;

  const openItem = () => {
    serviceItems.forEach((el) => {
      const btn = el.querySelector(".service-trigger");
      const content = el.querySelector(".service-panel");
      const isActive = el === item;
      el.classList.toggle("open", isActive);
      if (btn) btn.setAttribute("aria-expanded", String(isActive));
      if (content) content.setAttribute("aria-hidden", String(!isActive));
    });
  };

  item.addEventListener("mouseenter", openItem);
  trigger.addEventListener("focus", openItem);
  trigger.addEventListener("click", openItem);
});

const stackedContainer = document.querySelector("[data-stacked-container]");
const stackedCards = Array.from(document.querySelectorAll(".stacked-card"));

if (stackedContainer && stackedCards.length) {
  const updateStacked = () => {
    if (window.innerWidth <= 900) {
      stackedCards.forEach((card) => {
        card.style.transform = "";
        card.style.zIndex = "";
      });
      return;
    }

    const scrollY = window.scrollY;
    const containerTop = stackedContainer.offsetTop;
    const cardHeight = stackedCards[0].offsetHeight;
    const step = cardHeight * 0.85;

    stackedCards.forEach((card, index) => {
      const start = containerTop + index * step;
      const progress = Math.max(0, Math.min(1, (scrollY + 120 - start) / step));
      const eased = Math.pow(progress, 1.1);
      const scale = 1 - eased * 0.04;
      const translate = -eased * 24;
      card.style.transform = `translateY(${translate}px) scale(${scale})`;
      // Higher index cards should sit above previous ones
      card.style.zIndex = String(index + 1);
    });
  };

  window.addEventListener("scroll", () => window.requestAnimationFrame(updateStacked), {
    passive: true,
  });
  window.addEventListener("resize", updateStacked);
  updateStacked();
}

// Header scroll effect
const siteHeader = document.querySelector(".site-header");
if (siteHeader) {
  const handleScroll = () => {
    if (window.scrollY > 50) {
      siteHeader.classList.add("scrolled");
    } else {
      siteHeader.classList.remove("scrolled");
    }
  };
  window.addEventListener("scroll", handleScroll, { passive: true });
  handleScroll(); // Check initial state
}
