import { useState } from 'react';
import ManualScrape from './components/ManualScrape';
import RecurringScrape from './components/RecurringScrape';

export default function App() {
  const [activeTab, setActiveTab] = useState('manual');

  return (
    <div className="app-container">
      <div className="app-content">
        <header className="app-header">
          <h1>Shopify Review Scraper</h1>
          <p>Extract reviews from any Shopify App Store page</p>
        </header>

        <div className="tab-container">
          <button
            className={`tab-btn ${activeTab === 'manual' ? 'active' : ''}`}
            onClick={() => setActiveTab('manual')}
          >
            Manual Scrape
          </button>
          <button
            className={`tab-btn ${activeTab === 'recurring' ? 'active' : ''}`}
            onClick={() => setActiveTab('recurring')}
          >
            Recurring Scrape
          </button>
        </div>

        {activeTab === 'manual' ? <ManualScrape /> : <RecurringScrape />}
      </div>
    </div>
  );
}
