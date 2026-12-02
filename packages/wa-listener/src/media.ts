import { GoogleGenAI } from '@google/genai';

/**
 * Photos and voice notes from listened chats: described / transcribed by Gemini on Vertex (the VM's service
 * account), in memory only. Vertex doesn't train on requests. Failures become a short placeholder.
 */
const ai = new GoogleGenAI({ vertexai: true, project: process.env.GOOGLE_CLOUD_PROJECT ?? 'story-teller-app-01', location: 'global' });
const MODEL = 'gemini-3-flash-preview';

async function ask(buf: Buffer, mime: string, prompt: string): Promise<string> {
  const r = await ai.models.generateContent({
    model: MODEL,
    contents: [{ role: 'user', parts: [{ inlineData: { mimeType: mime, data: buf.toString('base64') } }, { text: prompt }] }],
  });
  return (r.text ?? '').trim().slice(0, 1500);
}

export async function describeImage(buf: Buffer, mime: string): Promise<string> {
  try {
    const t = await ask(buf, mime, 'Опиши фото для менеджера охранной компании одной-двумя фразами по-русски. Перепиши дословно любой видимый текст (документы, табло, записки). Если фото личное и не про работу — ответь только: личное.');
    return t ? `[фото: ${t}]` : '[фото не распознано]';
  } catch { return '[фото не распознано]'; }
}

export async function transcribeVoice(buf: Buffer, mime: string, seconds: number): Promise<string> {
  try {
    const t = await ask(buf, mime.split(';')[0], 'Дословно расшифруй это голосовое сообщение (иврит, русский или другой язык). Если не по-русски — дай расшифровку и перевод на русский. Только текст, без комментариев.');
    return t ? `[голосовое ${seconds} с: ${t}]` : '[голосовое не распознано]';
  } catch { return '[голосовое не распознано]'; }
}
