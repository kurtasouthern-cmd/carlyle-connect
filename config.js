// Firebase settings for Carlyle Connect.
// These values are meant to be public; access is protected by firestore.rules.
export const firebaseConfig = {
  apiKey: "PASTE_API_KEY",
  authDomain: "PASTE_PROJECT.firebaseapp.com",
  projectId: "PASTE_PROJECT",
  storageBucket: "PASTE_PROJECT.appspot.com",
  messagingSenderId: "PASTE_SENDER_ID",
  appId: "PASTE_APP_ID"
};

// The building admin. This person can verify residents and remove posts.
// Must match ADMIN_EMAIL in firestore.rules.
export const ADMIN_EMAIL = "kurtasouthern@gmail.com";
