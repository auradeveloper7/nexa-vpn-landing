document.addEventListener("wheel", (e) => {
  if (e.target.id === "globe") return;
  e.preventDefault();
}, { passive: false });

document.addEventListener("touchmove", (e) => {
  if (e.target.closest("#globe, textarea, input")) return;
  e.preventDefault();
}, { passive: false });
