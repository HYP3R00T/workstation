import { api } from "./api.js";

const list = document.querySelector("#list");
async function draw() {
  const recipes = await api("/recipes");
  list.replaceChildren(
    ...recipes.map((r) => {
      const li = document.createElement("li");
      li.className = r.cooked ? "done" : "";
      const b = document.createElement("button");
      b.textContent = r.cooked ? "Again" : "Cooked";
      b.onclick = async () => {
        await api("/recipes/" + r.id, {
          method: "PATCH",
          body: { cooked: !r.cooked },
        });
        draw();
      };
      li.append(b, r.title);
      return li;
    }),
  );
  document.querySelector("#note").textContent = window.describe(recipes.length);
}
document.addEventListener("DOMContentLoaded", draw);
document.querySelector("#add").addEventListener("submit", async (e) => {
  e.preventDefault();
  try {
    await api("/recipes", {
      method: "POST",
      body: { title: e.target.title.value },
    });
    e.target.reset();
    draw();
  } catch (error) {
    document.querySelector("#note").textContent = "Error: " + error.message;
  }
});
