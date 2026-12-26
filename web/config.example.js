// greatride – הגדרות. העתיקו את הקובץ ל-config.js ומלאו את הערכים.
// המפתח הציבורי (anon) של Supabase מיועד להיות גלוי בדפדפן. ההגנה על הנתונים היא בהרשאות שבמסד.
window.GREATRIDE_CONFIG = {
  SUPABASE_URL: 'https://YOUR-PROJECT.supabase.co',
  SUPABASE_ANON_KEY: 'YOUR-ANON-KEY',
  MAPTILER_KEY: 'YOUR-MAPTILER-KEY',   // אפשר להשאיר ריק: המפה תוצג עם אריחי OpenStreetMap
  CENTER: [35.12, 32.66],              // מרכז המפה בפתיחה [lon, lat]
  ZOOM: 10.3
};
