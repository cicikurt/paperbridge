import { createRoot } from 'react-dom/client';

const hasFirebaseConfig =
  import.meta.env.WXT_FIREBASE_PROJECT_ID?.trim() &&
  import.meta.env.WXT_FIREBASE_API_KEY?.trim();

createRoot(document.getElementById('root')!).render(
  <main>
    <h1>PaperBridge</h1>
    <p>{hasFirebaseConfig ? '已提供 Firebase 配置，连接功能待接入。' : 'Firebase 尚未配置'}</p>
  </main>,
);
