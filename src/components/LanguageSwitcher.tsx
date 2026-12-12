import React, { useEffect, useState } from 'react';
import { Globe } from 'lucide-react';
import { motion } from 'motion/react';

export default function LanguageSwitcher() {
  const [currentLang, setCurrentLang] = useState<'en' | 'th'>('en');

  useEffect(() => {
    // Check current language from cookie if Google Translate has set it
    const match = document.cookie.match(/(^|;) ?googtrans=([^;]*)(;|$)/);
    if (match) {
      const parts = match[2].split('/');
      if (parts.length > 2 && parts[2] === 'th') {
        setCurrentLang('th');
      }
    }
  }, []);

  const switchLanguage = (lang: 'en' | 'th') => {
    setCurrentLang(lang);
    
    // Attempt to trigger through combo box first for a smooth transition
    const select = document.querySelector('.goog-te-combo') as HTMLSelectElement | null;
    if (select) {
      // Trigger native change to update the translation
      select.value = lang;
      select.dispatchEvent(new Event('change', { bubbles: true }));
    } else {
      // Create googtrans cookie and reload if select isn't available
      const domain = window.location.hostname;
      document.cookie = `googtrans=/en/${lang}; path=/`;
      if (domain !== 'localhost') {
        document.cookie = `googtrans=/en/${lang}; path=/; domain=.${domain}`;
        document.cookie = `googtrans=/en/${lang}; path=/; domain=${domain}`;
      }
      setTimeout(() => {
        window.location.reload();
      }, 300);
    }
  };

  return (
    <motion.div 
      drag
      dragMomentum={false}
      whileDrag={{ scale: 1.05, opacity: 0.9 }}
      className="fixed bottom-4 right-4 z-[3500] bg-white rounded-full p-2 py-2 pr-4 shadow-2xl border border-slate-200 flex items-center gap-2 cursor-grab active:cursor-grabbing touch-none"
    >
      <div className="bg-cyan-100 p-2 rounded-full text-cyan-600">
        <Globe className="w-5 h-5" />
      </div>
      <div className="flex gap-1 ml-1 bg-slate-100 rounded-lg p-1">
        <button
          onClick={() => switchLanguage('en')}
          className={`px-3 py-1 text-sm font-bold rounded-md transition-all ${currentLang === 'en' ? 'bg-white text-cyan-700 shadow-sm' : 'text-slate-500 hover:text-slate-700'}`}
        >
          EN
        </button>
        <button
          onClick={() => switchLanguage('th')}
          className={`px-3 py-1 text-sm font-bold rounded-md transition-all ${currentLang === 'th' ? 'bg-white text-cyan-700 shadow-sm' : 'text-slate-500 hover:text-slate-700'}`}
        >
          TH
        </button>
      </div>
    </motion.div>
  );
}
