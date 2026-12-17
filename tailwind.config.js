/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{js,jsx}'],
  theme: {
    extend: {
      colors: {
        navy: {
          50: '#eef4ff',
          100: '#d9e6ff',
          200: '#bcd3ff',
          300: '#8eb6ff',
          400: '#598fff',
          500: '#3267f4',
          600: '#1f49d9',
          700: '#1a3aa9',
          800: '#172f82',
          900: '#0b1f4d',
          950: '#061430',
        },
        sky: {
          50: '#f0faff',
          100: '#e0f5ff',
          200: '#bceeff',
          300: '#88e0ff',
          400: '#4acbff',
          500: '#1eb2ef',
          600: '#088fca',
          700: '#0873a5',
          800: '#0c5d85',
          900: '#0e4e70',
        },
      },
      boxShadow: {
        card: '0 10px 30px -12px rgba(11, 31, 77, 0.25)',
        soft: '0 2px 10px rgba(11, 31, 77, 0.08)',
      },
      fontFamily: {
        sans: ['Inter', 'ui-sans-serif', 'system-ui', 'sans-serif'],
      },
    },
  },
  plugins: [],
};
