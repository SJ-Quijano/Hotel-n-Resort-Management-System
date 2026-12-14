// Hero element, image list, and rotation settings.
const homeHero = document.querySelector(".home-hero");
const heroImages = [
  "https://images.unsplash.com/photo-1571896349842-33c89424de2d?auto=format&fit=crop&w=2000&q=88",
  "https://images.unsplash.com/photo-1540541338287-41700207dee6?auto=format&fit=crop&w=2000&q=88",
  "https://images.unsplash.com/photo-1500375592092-40eb2168fd21?auto=format&fit=crop&w=2000&q=88",
  "https://images.unsplash.com/photo-1517248135467-4c7edcad34c4?auto=format&fit=crop&w=2000&q=88",
  "https://images.unsplash.com/photo-1576013551627-0cc20b96c2a7?auto=format&fit=crop&w=2000&q=88",
  "https://images.unsplash.com/photo-1518837695005-2083093ee35b?auto=format&fit=crop&w=2000&q=88"
];
let activeHeroImage = 0;
let heroTransitioning = false;
let heroRotationTimer = null;
const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;

// Advance the hero image with a short cross-fade.
function showNextHeroImage() {
  if (heroTransitioning) return;

  activeHeroImage = (activeHeroImage + 1) % heroImages.length;
  const image = `url("${heroImages[activeHeroImage]}")`;
  heroTransitioning = true;
  homeHero.style.setProperty("--hero-next-image", image);
  homeHero.classList.add("is-transitioning");

  window.setTimeout(() => {
    homeHero.style.setProperty("--hero-current-image", image);
    homeHero.classList.remove("is-transitioning");
    homeHero.style.removeProperty("--hero-next-image");
    heroTransitioning = false;
  }, 500);
}

// Stop automatic hero image rotation.
function pauseHeroRotation() {
  window.clearInterval(heroRotationTimer);
  heroRotationTimer = null;
}

// Start or restart hero rotation unless motion or the page is hidden.
function startHeroRotation() {
  pauseHeroRotation();
  if (reduceMotion || document.hidden) return;
  heroRotationTimer = window.setInterval(showNextHeroImage, 6500);
}

document.addEventListener("visibilitychange", startHeroRotation);
startHeroRotation();

// Reveal selected home-page sections as they enter the viewport.
if ("IntersectionObserver" in window && !reduceMotion) {
  const revealObserver = new IntersectionObserver((entries, observer) => {
    entries.forEach((entry) => {
      if (entry.isIntersecting) {
        entry.target.classList.add("is-visible");
        observer.unobserve(entry.target);
      }
    });
  }, { threshold: 0.12 });
  const revealTargets = document.querySelectorAll(
    ".home-benefit, .welcome-section > *, .stay-image, .stay-card, .amenities-showcase-heading > *, .amenity-feature, .site-footer > *"
  );
  revealTargets.forEach((target) => {
    target.classList.add("home-reveal");
    revealObserver.observe(target);
  });
}
