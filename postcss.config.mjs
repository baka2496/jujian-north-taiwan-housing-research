import tailwindcss from "@tailwindcss/postcss";
import darkTheme from "./build/dark-theme.mjs";

const config = {
  plugins: [darkTheme(), tailwindcss()],
};

export default config;
