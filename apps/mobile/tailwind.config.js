/** @type {import('tailwindcss').Config} */
module.exports = {
  content: ["./app/**/*.{ts,tsx}", "./components/**/*.{ts,tsx}"],
  presets: [require("nativewind/preset")],
  theme: {
    extend: {
      colors: {
        canvas: "#F5F6F8",
        surface: "#FFFFFF",
        ink: "#12141A",
        graphite: "#525C6C",
        fiesta: "#E84225",
        marigold: "#F5B301",
        verdigris: "#0D8A6A",
        hairline: "#DCE1E8",
      },
    },
  },
  plugins: [],
};
