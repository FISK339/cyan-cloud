
export async function initAIAssistantMainButton() {
  const button = document.querySelector("[data-ai-assistant-open]");
  const chat = document.querySelector("[data-ai-assistant-chat]");
  const closeButton = chat?.querySelector("[data-ai-assistant-close]");
  const form = chat?.querySelector("[data-ai-assistant-form]");
  const input = form?.querySelector("input");
  const messages = chat?.querySelector("[data-ai-assistant-messages]");

  const history = [];

  if (!chat || !closeButton || !form || !input || !messages) return;

  const setOpen = (open) => {
    if (open) {
      chat.hidden = false;
      chat.classList.remove("is-closing");
      chat.setAttribute("aria-hidden", "false");
      input.focus();
      return;
    }

    chat.classList.add("is-closing");
    chat.setAttribute("aria-hidden", "true");

    chat.addEventListener(
      "animationend",
      () => {
        chat.hidden = true;
        chat.classList.remove("is-closing");
      },
      { once: true }
    );
  };

  setOpen(false);

  button?.addEventListener("click", () => {
    setOpen(chat.hidden);
  });

  window.addEventListener("ai-assistant:open", () => setOpen(true));

  closeButton.addEventListener("click", () => setOpen(false));

  document.addEventListener("keydown", (event) => {
    if (event.key === "Escape" && !chat.hidden) {
      setOpen(false);
    }
  });

  // Отправка сообщения
  form.addEventListener("submit", async (event) => {
    event.preventDefault();

    const text = input.value.trim();

    if (!text) return;

    // Сообщение пользователя
    const userMessage = document.createElement("p");

    userMessage.className = "ai-assistant-chat-message";
    userMessage.textContent = text;

    messages.append(userMessage);

    input.value = "";

    history.push({
      role: "user",
      content: text
    });

    // Пустой блок для постепенного появления ответа
    const reply = document.createElement("p");

    reply.className =
      "ai-assistant-chat-message ai-assistant-chat-message--reply";

    messages.append(reply);
    messages.scrollTop = messages.scrollHeight;

    try {
      const response = await fetch(
        "https://clifts-backend.onrender.com/chat",
        {
          method: "POST",

          headers: {
            "Content-Type": "application/json"
          },

          body: JSON.stringify({
            message: text,
            history: history.slice(0, -1)
          })
        }
      );

      if (!response.ok) {
        const data = await response.json().catch(() => ({}));

        throw new Error(data.error || "Chat request failed");
      }

      if (!response.body) {
        throw new Error("Streaming is not supported by this browser");
      }

      const reader = response.body.getReader();
      const decoder = new TextDecoder();

      let buffer = "";
      let streamedReply = "";
      let streamFinished = false;

      // Обработка одного SSE-события
      const processEvent = (rawEvent) => {
        const lines = rawEvent.split(/\r?\n/);

        let eventName = "message";
        const dataLines = [];

        for (const line of lines) {
          if (line.startsWith("event:")) {
            eventName = line.slice(6).trim();
          }

          if (line.startsWith("data:")) {
            dataLines.push(line.slice(5).trim());
          }
        }

        if (!dataLines.length) return;

        const data = JSON.parse(dataLines.join("\n"));

        if (eventName === "delta") {
          streamedReply += data.text;
          reply.textContent = streamedReply;

          messages.scrollTop = messages.scrollHeight;
        }

        if (eventName === "done") {
          streamFinished = true;
        }

        if (eventName === "error") {
          throw new Error(data.message || "Streaming failed");
        }
      };

      // Читаем поток по мере поступления данных
      while (true) {
        const { value, done } = await reader.read();

        if (done) break;

        buffer += decoder.decode(value, { stream: true });

        const events = buffer.split(/\r?\n\r?\n/);

        buffer = events.pop() ?? "";

        for (const rawEvent of events) {
          processEvent(rawEvent);
        }
      }

      // Обрабатываем оставшиеся данные
      buffer += decoder.decode();

      if (buffer.trim()) {
        processEvent(buffer);
      }

      if (!streamFinished) {
        throw new Error("Stream ended unexpectedly");
      }

      // Сохраняем завершённый ответ в историю
      history.push({
        role: "assistant",
        content: streamedReply
      });

    } catch (error) {
      console.error("AI assistant request failed:", error);

      reply.remove();

      const errorMessage = document.createElement("p");

      errorMessage.className =
        "ai-assistant-chat-message ai-assistant-chat-message--reply";

      errorMessage.textContent =
        "Не удалось получить ответ. Попробуйте ещё раз.";

      messages.append(errorMessage);
    }

    messages.scrollTop = messages.scrollHeight;
  });
}
