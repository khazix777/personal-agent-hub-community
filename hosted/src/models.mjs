// Only this public catalog is serialized into the settings bundle by build.mjs.
export const catalog = [
  { id: 'gpt', label: 'OpenAI', models: ['gpt-5.4-mini', 'gpt-6-luna'] },
  { id: 'ds', label: 'DeepSeek', models: ['deepseek-flash', 'deepseek-v4-pro'] },
  { id: 'google', label: 'Gemini', models: ['gemini-3.5-flash-lite', 'gemini-3.6-flash'] },
]
