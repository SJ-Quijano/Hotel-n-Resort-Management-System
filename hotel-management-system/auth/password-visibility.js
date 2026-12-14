// Attach show and hide controls to password fields.
function setupPasswordEyes() {
  document.querySelectorAll(".password-field").forEach((field) => {
    const input = field.querySelector("input");
    const toggle = field.querySelector(".password-toggle");
    if (!input || !toggle) return;

    toggle.addEventListener("click", () => {
      const show = input.type === "password";
      input.type = show ? "text" : "password";
      toggle.setAttribute("aria-pressed", String(show));
      toggle.setAttribute("aria-label", show ? "Hide password" : "Show password");
      toggle.classList.toggle("is-showing", show);
    });
  });
}
