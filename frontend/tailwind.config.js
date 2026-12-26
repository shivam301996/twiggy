/** @type {import('tailwindcss').Config} */
module.exports = {
  darkMode: "class",
  content: ["./src/**/*.{js,ts,jsx,tsx,mdx}"],
  theme: {
    extend: {
      fontFamily: {
        brand: ['"Fraunces"', "Georgia", "serif"],
      },
      colors: {
        twiggy: {
          50: "#FFF5F0",
          100: "#FFE6DA",
          500: "#FF5A1F",
          600: "#E64810",
          700: "#C23B0C",
        },
      },
    },
  },
  plugins: [],
};
