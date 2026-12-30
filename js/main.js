const button = document.querySelector(".menu-button");
const menu = document.querySelector("#menu");

button.addEventListener("click", () => {
  const isOpen = menu.classList.toggle("open");
  button.setAttribute("aria-expanded", isOpen);
});