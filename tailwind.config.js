/** @type {import('tailwindcss').Config} */
module.exports = {
  content: [
    "./public/index.html",
    "./src/**/*.{js,jsx,ts,tsx}",
  ],
  theme: {
    extend: {
      colors: {
        primary: '#0f172a', // Dark slate
        secondary: '#1e293b', // Slate
        accent: '#3b82f6', // Blue
        success: '#10b981', // Green
        warning: '#f59e0b', // Amber
        danger: '#ef4444', // Red
        light: '#f8fafc', // Very light
      },
      spacing: {
        sidebar: '280px',
      }
    },
  },
  plugins: [],
}
