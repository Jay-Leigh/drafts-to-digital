module.exports = {
  content: ['./index.html'],
  safelist: ['hidden', 'flex'],
  theme: {
    extend: {
      fontFamily: {
        display: ['"DM Serif Display"', 'serif'],
        body: ['"Outfit"', 'sans-serif'],
      },
      colors: {
        ink: '#1a2e1c',
        parchment: '#f5f0e1',
        warm: '#d4c9a8',
        accent: '#2c5f2d',
        'accent-deep': '#1e4620',
        sage: '#6b8f71',
        mist: '#eae5d6',
        surface: '#faf7f0',
      },
    },
  },
};
