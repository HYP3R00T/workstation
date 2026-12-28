// <copy-text>: the button in it copies the text of the <code> in it, and says so.

customElements.define(
  "copy-text",
  class extends HTMLElement {
    connectedCallback() {
      const button = this.querySelector("button");
      button?.addEventListener("click", async () => {
        const text = this.querySelector("code")?.textContent ?? "";
        button.textContent = await navigator.clipboard.writeText(text).then(
          () => "Copied",
          () => "Not copied",
        );
        setTimeout(() => {
          button.textContent = "Copy";
        }, 1800);
      });
    }
  },
);
