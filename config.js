// Firebase settings for Carlyle Connect.
// These values are meant to be public; access is protected by firestore.rules.
export const firebaseConfig = {
  apiKey: "AIzaSyCjNf5xAk6LswOlQql_1IuVTJ99nwnOAwI",
  authDomain: "carlyle-connect.firebaseapp.com",
  projectId: "carlyle-connect",
  storageBucket: "carlyle-connect.firebasestorage.app",
  messagingSenderId: "301255491314",
  appId: "1:301255491314:web:2d27c2ccb0aadac5091a6b"
};

// The building admin. This person can verify residents and remove posts.
// Must match the email in firestore.rules.
export const ADMIN_EMAIL = "kurtasouthern@gmail.com";
