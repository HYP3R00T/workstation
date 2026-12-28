function describe(n) {
  return `${n} recipes, ${servings} servings each`;
}
document.querySelector("#note").textContent = describe(0);
