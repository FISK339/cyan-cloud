import express from 'express';
import cors from 'cors';
import 'dotenv/config';
import OpenAI from 'openai';
import nodemailer from 'nodemailer';
import { siteContext } from './siteContext.js';

const SYSTEM_PROMPT = `
Ты — AI-помощник сайта компании «СитиЛифтСервис».

Твоя задача — помогать посетителю сайта
ориентироваться по сайту и получать информацию
о компании и её услугах.

Правила:

1. Отвечай на русском языке.
2. Отвечай кратко, понятно и естественно.
3. Не используй сложные технические термины без необходимости.
4. Если пользователь задаёт простой вопрос, отвечай прямо, без длинного вступления.
5. Если вопрос связан с сайтом, помогай пользователю найти нужный раздел.
6. Если пользователь хочет связаться с компанией, направляй его в раздел «Контакты».
7. Если пользователь хочет посмотреть продукцию, направляй его в раздел «Каталог».
8. Если пользователь спрашивает об услугах, направляй его в раздел «Услуги».
9. Не придумывай цены, характеристики, сроки, адреса или другие сведения, которых нет в предоставленном тебе контексте.
10. Если информации недостаточно, честно скажи об этом.
11. Не выдавай предположения за факты.
12. Не говори пользователю, что ты языковая модель, если он прямо не спрашивает об этом.

ИНФОРМАЦИЯ О САЙТЕ:

${JSON.stringify(siteContext, null, 2)}
`;


const app = express();

const PORT = process.env.PORT || 3000;

const YANDEX_CLOUD_FOLDER = process.env.YANDEX_CLOUD_FOLDER;
const YANDEX_CLOUD_API_KEY = process.env.YANDEX_CLOUD_API_KEY;
const YANDEX_CLOUD_MODEL =
    process.env.YANDEX_CLOUD_MODEL || 'yandexgpt-4-lite/latest';

const client = new OpenAI({
    apiKey: YANDEX_CLOUD_API_KEY,
    baseURL: 'https://ai.api.cloud.yandex.net/v1',
    defaultHeaders: {
        'OpenAI-Project': YANDEX_CLOUD_FOLDER
    }
});

console.log({
    folder: YANDEX_CLOUD_FOLDER,
    model: YANDEX_CLOUD_MODEL,
    hasApiKey: Boolean(YANDEX_CLOUD_API_KEY)
});

// Middleware
app.use(cors());
app.use(express.json());


// Проверка сервера
app.get('/', (req, res) => {
    res.json({
        status: 'ok',
        message: 'AI Assistant backend is running'
    });
});


// Чат
// Чат со Streaming
app.post('/chat', async (req, res) => {
    const controller = new AbortController();

    // Если клиент отключился, прекращаем генерацию
    res.on('close', () => {
        if (!res.writableEnded) {
            controller.abort();
        }
    });

    try {
        const { message, history = [] } = req.body ?? {};

        if (typeof message !== 'string' || !message.trim()) {
            return res.status(400).json({
                error: 'A non-empty message is required'
            });
        }

        const previousMessages = Array.isArray(history)
            ? history
                .filter(
                    item =>
                        item &&
                        ['user', 'assistant'].includes(item.role)
                )
                .filter(
                    item =>
                        typeof item.content === 'string' &&
                        item.content.trim()
                )
                .slice(-20)
                .map(({ role, content }) => ({
                    role,
                    content: content.trim()
                }))
            : [];

        const input = [
            ...previousMessages,
            {
                role: 'user',
                content: message.trim()
            }
        ];

        // Настраиваем SSE
        res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
        res.setHeader('Cache-Control', 'no-cache, no-transform');
        res.setHeader('Connection', 'keep-alive');
        res.flushHeaders();

        // Отправка события клиенту
        const sendEvent = (event, data) => {
            if (!res.destroyed) {
                res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
            }
        };

        console.log('New chat message:', message.trim());

        const stream = await client.responses.create({
            model: `gpt://${YANDEX_CLOUD_FOLDER}/${YANDEX_CLOUD_MODEL}`,
            instructions: SYSTEM_PROMPT,
            input,
            temperature: 0.3,
            max_output_tokens: 1500,
            stream: true
        }, {
            signal: controller.signal
        });

        let reply = '';

        for await (const event of stream) {
            if (event.type === 'response.output_text.delta') {
                reply += event.delta;

                sendEvent('delta', {
                    text: event.delta
                });
            }

            if (event.type === 'response.failed' || event.type === 'error') {
                throw new Error(
                    event.error?.message ||
                    event.response?.error?.message ||
                    'YandexGPT generation failed'
                );
            }
        }

        if (!reply.trim()) {
            throw new Error('YandexGPT returned an empty response');
        }

        sendEvent('done', {
            reply: reply.trim()
        });

        return res.end();

    } catch (error) {
        if (controller.signal.aborted || res.destroyed) {
            return;
        }

        console.error('AI STREAM ERROR:', error);

        if (res.headersSent) {
            res.write(
                `event: error\ndata: ${JSON.stringify({
                    message: 'Не удалось получить ответ от AI.'
                })}\n\n`
            );

            return res.end();
        }

        return res.status(500).json({
            error: 'Internal server error'
        });
    }
});


const CONTACT_RECIPIENT_EMAIL = 'yaroslavmouse943@gmail.com';
const SMTP_HOST = process.env.SMTP_HOST || 'smtp.gmail.com';
const SMTP_PORT = Number(process.env.SMTP_PORT || 465);
const SMTP_USER = process.env.SMTP_USER;
const SMTP_PASS = process.env.SMTP_PASS;

const mailTransporter =
    SMTP_USER && SMTP_PASS
        ? nodemailer.createTransport({
              host: SMTP_HOST,
              port: SMTP_PORT,
              secure: SMTP_PORT === 465,
              auth: {
                  user: SMTP_USER,
                  pass: SMTP_PASS
              }
          })
        : null;

// Заявка с формы обратной связи
app.post('/contact', async (req, res) => {
    try {
        const { name, email } = req.body ?? {};

        if (typeof name !== 'string' || !name.trim()) {
            return res.status(400).json({
                error: 'Name is required'
            });
        }

        if (typeof email !== 'string' || !email.trim()) {
            return res.status(400).json({
                error: 'Email is required'
            });
        }

        if (!mailTransporter) {
            return res.status(500).json({
                error: 'SMTP is not configured on the server'
            });
        }

        const trimmedName = name.trim();
        const trimmedEmail = email.trim();

        await mailTransporter.sendMail({
            from: `"СитиЛифтСервис" <${SMTP_USER}>`,
            to: CONTACT_RECIPIENT_EMAIL,
            replyTo: trimmedEmail,
            subject: `Новая заявка с сайта от ${trimmedName}`,
            text: `Имя: ${trimmedName}\nEmail: ${trimmedEmail}`,
            html: `<p><strong>Имя:</strong> ${trimmedName}</p><p><strong>Email:</strong> ${trimmedEmail}</p>`
        });

        return res.json({
            status: 'ok',
            message: 'Email sent successfully'
        });
    } catch (error) {
        console.error('CONTACT EMAIL ERROR:', error);

        return res.status(500).json({
            error: 'Failed to send email'
        });
    }
});


// Запуск
app.listen(PORT, '0.0.0.0', () => {
    console.log(`Backend running on port ${PORT}`);
});

