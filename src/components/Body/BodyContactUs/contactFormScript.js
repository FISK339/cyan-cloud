const CONTACT_API_URL = "https://clifts-backend.onrender.com/contact";

export function initContactForm() {
  const form = document.querySelector(".contact-us-form");
  const submitButton = document.querySelector(".contact-us-submit");

  if (!form || !submitButton) return;

  const defaultButtonText = submitButton.textContent;

  form.addEventListener("submit", async (event) => {
    event.preventDefault();

    const formData = new FormData(form);
    const name = String(formData.get("name") || "").trim();
    const email = String(formData.get("email") || "").trim();

    if (!name || !email) {
      alert("Пожалуйста, заполните имя и email.");
      return;
    }

    submitButton.disabled = true;
    submitButton.textContent = "Отправка...";

    try {
      const response = await fetch(CONTACT_API_URL, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ name, email }),
      });

      const data = await response.json().catch(() => ({}));

      if (!response.ok) {
        throw new Error(data.error || "Ошибка при отправке заявки");
      }

      form.reset();
      alert("Заявка успешно отправлена! Мы свяжемся с вами в ближайшее время.");
    } catch (error) {
      console.error("Contact form error:", error);
      alert("Не удалось отправить заявку. Попробуйте позже.");
    } finally {
      const checkbox = form.querySelector(".contact-us-politics-checkbox");
      submitButton.textContent = defaultButtonText;
      submitButton.disabled = !(checkbox && checkbox.checked);
    }
  });
}
