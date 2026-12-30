// Contact page — posts the form to Formspree, links to the author's chat.

import { toast } from "./shell.js";
import { APP_CONFIG } from "./config.js";

const $ = (id) => document.getElementById(id);
// Formspree endpoint — submissions land in the author's inbox.
const FORMSPREE_ENDPOINT = "https://formspree.io/f/mgayqwpy";

const params = new URLSearchParams(location.search);
if (params.get("type") === "deletion") $("c-type").value = "Account deletion";

if (APP_CONFIG.authorUid) {
  $("author-chat-link").href = "chat/?u=" + encodeURIComponent(APP_CONFIG.authorUid);
}

const form = $("contact-form");
const status = $("contact-status");
const submitBtn = form.querySelector('button[type="submit"]');

function setStatus(kind, text) {
  status.className = "notice " + kind;
  status.textContent = text;
  status.classList.remove("hidden");
}

form.addEventListener("submit", async (e) => {
  e.preventDefault();
  status.classList.add("hidden");

  const type = $("c-type").value;
  const name = $("c-name").value.trim();
  const email = $("c-email").value.trim();
  const message = $("c-msg").value.trim();

  if (!name || !email || !message) return toast("Please fill in name, email and message.");
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return toast("Please enter a valid email address.");

  const label = submitBtn.textContent;
  submitBtn.disabled = true;
  submitBtn.textContent = "Sending…";

  try {
    const res = await fetch(FORMSPREE_ENDPOINT, {
      method: "POST",
      headers: { "Content-Type": "application/json", Accept: "application/json" },
      body: JSON.stringify({
        _subject: `[socialpause] ${type}`,
        type, name, email, message
      })
    });
    if (!res.ok) throw new Error("HTTP " + res.status);
    setStatus("ok", "Message sent. We will reply to " + email + ".");
    form.reset();
  } catch (err) {
    console.error(err);
    setStatus("danger", "Could not send the message (" + (err.message || err) + "). Try again in a moment, or message the author from the chat.");
  } finally {
    submitBtn.disabled = false;
    submitBtn.textContent = label;
  }
});
