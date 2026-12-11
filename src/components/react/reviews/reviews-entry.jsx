import React from 'react';
import { createRoot } from 'react-dom/client';
import ReviewsPage from './ReviewsPage.jsx';
import { installBackButton } from '../shared/backButton.js';
import { releaseScreenOn } from '../shared/screenOn.js';

function mount() {
  const target = document.getElementById('reviews-root');
  if (target) createRoot(target).render(<ReviewsPage />);
}

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', mount);
} else {
  mount();
}

installBackButton();
releaseScreenOn();
