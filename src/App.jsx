import React, { useState, useEffect, useRef, useCallback, createContext, useContext, useMemo, lazy, Suspense } from 'react';
import { 
  Book, Settings, Download, Upload, Lock, LayoutDashboard, 
  FileText, Plus, Trash2, X, Save, Search, LogOut, 
  ChevronRight, AlertCircle, CheckCircle2, FileArchive,
  FolderOpen, Hash, MoreVertical, Link2, Play,
  Image as ImageIcon, Bold, Italic, Underline, List,
  CheckSquare, AlignLeft, Maximize2, ShieldAlert,
  Moon, Sun, Clock, Star, ArrowDown, ArrowUp, Activity,
  Archive, Pin, Image as ImgIcon, Smile, ZoomIn, ZoomOut,
  ChevronLeft, Bookmark, RotateCcw, AlertTriangle, File,
  Edit2, Tag, DownloadCloud, ImagePlus, MessageSquare,
  ListTree
} from 'lucide-react';

// ==========================================
// 0. CDN IMPORTS & INJECTIONS
// ==========================================
const injectScript = (src) => new Promise((resolve, reject) => {
  if (document.querySelector(`script[src="${src}"]`)) return resolve();
  const script = document.createElement('script');
  script.src = src;
  script.onload = resolve;
  script.onerror = reject;
  document.head.appendChild(script);
});

const injectStyle = (href) => {
  if (document.querySelector(`link[href="${href}"]`)) return;
  const link = document.createElement('link');
  link.rel = 'stylesheet';
  link.href = href;
  document.head.appendChild(link);
};

// ==========================================
// 1. ADVANCED DATABASE LAYER (IndexedDB v5)
// ==========================================
const DB_NAME = 'StudyBundleProDB';
const DB_VERSION = 5; // Bumped to v5 for Bookmarks store

const initDB = () => {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, DB_VERSION);
    request.onerror = (e) => reject(e);
    request.onsuccess = (e) => resolve(e.target.result);
    request.onupgradeneeded = (e) => {
      const db = e.target.result;
      if (!db.objectStoreNames.contains('sections')) {
        const store = db.createObjectStore('sections', { keyPath: 'id' });
        store.createIndex('order', 'order', { unique: false });
      }
      if (!db.objectStoreNames.contains('documents')) {
        const store = db.createObjectStore('documents', { keyPath: 'id' });
        store.createIndex('sectionId', 'sectionId', { unique: false });
        store.createIndex('createdAt', 'createdAt', { unique: false });
        store.createIndex('order', 'order', { unique: false });
      }
      if (!db.objectStoreNames.contains('document_text')) {
        db.createObjectStore('document_text', { keyPath: 'id' }); 
      }
      if (!db.objectStoreNames.contains('notes')) {
        const store = db.createObjectStore('notes', { keyPath: 'id' });
        store.createIndex('docId', 'docId', { unique: false });
      }
      if (!db.objectStoreNames.contains('tags')) {
        db.createObjectStore('tags', { keyPath: 'id' });
      }
      if (!db.objectStoreNames.contains('trash')) {
        db.createObjectStore('trash', { keyPath: 'id' });
      }
      if (!db.objectStoreNames.contains('annotations')) {
        const store = db.createObjectStore('annotations', { keyPath: 'id' });
        store.createIndex('docId', 'docId', { unique: false });
      }
      if (!db.objectStoreNames.contains('bookmarks')) {
        const store = db.createObjectStore('bookmarks', { keyPath: 'id' });
        store.createIndex('docId', 'docId', { unique: false });
      }
      if (!db.objectStoreNames.contains('logs')) {
        db.createObjectStore('logs', { keyPath: 'id', autoIncrement: true });
      }
    };
  });
};

const dbAPI = {
  async executeTx(storeName, mode, callback) {
    const db = await initDB();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(storeName, mode);
      const req = callback(tx.objectStore(storeName), tx);
      if (req) {
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => reject(req.error);
      }
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  },
  save: (store, data) => dbAPI.executeTx(store, 'readwrite', (s) => s.put(data)),
  getAll: (store) => dbAPI.executeTx(store, 'readonly', (s) => s.getAll()),
  delete: (store, id) => dbAPI.executeTx(store, 'readwrite', (s) => s.delete(id)),
  get: (store, id) => dbAPI.executeTx(store, 'readonly', (s) => s.get(id)),
  
  async softDelete(storeName, id) {
    const db = await initDB();
    return new Promise((resolve, reject) => {
      const tx = db.transaction([storeName, 'trash'], 'readwrite');
      const getReq = tx.objectStore(storeName).get(id);
      getReq.onsuccess = () => {
        if (!getReq.result) return resolve();
        tx.objectStore('trash').put({
          id, originalStore: storeName, data: getReq.result, deletedAt: Date.now()
        });
        tx.objectStore(storeName).delete(id);
      };
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  },
  async logAction(action, details) {
    return this.save('logs', { action, details, timestamp: Date.now() });
  }
};

// ==========================================
// 2. GLOBAL STATE & PWA
// ==========================================
const AppContext = createContext();
const PREDEFINED_EMOJIS = ['📁','📚','📝','🧠','🔬','💻','🎨','📊','🌍','🚀','⭐','💡','📌','🎯','🔥'];

function AppProvider({ children }) {
  const [sections, setSections] = useState([]);
  const [activeSectionId, setActiveSectionId] = useState('all');
  const [documents, setDocuments] = useState([]);
  const [docTexts, setDocTexts] = useState([]);
  const [tags, setTags] = useState([]);
  const [trash, setTrash] = useState([]);
  const [globalLoading, setGlobalLoading] = useState(true);
  const [theme, setTheme] = useState('dark');
  const [notification, setNotification] = useState(null);
  const [installPrompt, setInstallPrompt] = useState(null);
  
  const [librariesLoaded, setLibrariesLoaded] = useState({ 
    domPurify: null, pdfjs: null, katex: null, Virtuoso: null, JSZip: null 
  });

  useEffect(() => {
    loadData();
    setupPWA();
    loadExternalLibraries();
    
    if (window.matchMedia && window.matchMedia('(prefers-color-scheme: light)').matches) {
      setTheme('light');
    }

    const handleKeyDown = (e) => {
      if ((e.ctrlKey || e.metaKey) && e.key === 'k') {
        e.preventDefault();
        document.getElementById('global-search-input')?.focus();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, []);

  const loadData = async () => {
    try {
      const [sec, docs, t, tr, dTexts] = await Promise.all([
        dbAPI.getAll('sections'), dbAPI.getAll('documents'),
        dbAPI.getAll('tags'), dbAPI.getAll('trash'),
        dbAPI.getAll('document_text')
      ]);
      setSections(sec.sort((a, b) => a.order - b.order));
      // Sort docs by order if available, else date
      setDocuments(docs.sort((a, b) => {
         if(a.order !== undefined && b.order !== undefined) return a.order - b.order;
         return b.createdAt - a.createdAt;
      }));
      setTags(t);
      setDocTexts(dTexts);
      
      const THIRTY_DAYS = 30 * 24 * 60 * 60 * 1000;
      const now = Date.now();
      let purged = 0;
      for (const item of tr) {
         if (now - item.deletedAt > THIRTY_DAYS) {
             await dbAPI.delete('trash', item.id);
             purged++;
         }
      }
      const updatedTrash = tr.filter(item => now - item.deletedAt <= THIRTY_DAYS);
      setTrash(updatedTrash);
      if (purged > 0) showNotification(`Purged ${purged} old items from trash automatically.`, 'info');

    } catch (e) {
      console.error(e);
      showNotification('Failed to load local database.', 'error');
    } finally {
      setGlobalLoading(false);
    }
  };

  const loadExternalLibraries = async () => {
    try {
      const DOMPurify = (await import('https://esm.sh/dompurify')).default;
      injectStyle('https://cdn.jsdelivr.net/npm/katex@0.16.8/dist/katex.min.css');
      await injectScript('https://cdn.jsdelivr.net/npm/katex@0.16.8/dist/katex.min.js');
      injectStyle('https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf_viewer.min.css');
      await injectScript('https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.min.js');
      window.pdfjsLib.GlobalWorkerOptions.workerSrc = 'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.worker.min.js';
      const VirtuosoModule = await import('https://esm.sh/react-virtuoso');
      const JSZipModule = (await import('https://esm.sh/jszip')).default;

      setLibrariesLoaded({ 
        domPurify: DOMPurify, pdfjs: window.pdfjsLib, katex: window.katex,
        Virtuoso: VirtuosoModule.Virtuoso, JSZip: JSZipModule
      });
    } catch (err) {
      console.warn("Some CDN libraries failed to load. Fallbacks will be used.", err);
    }
  };

  const setupPWA = () => {
    const manifest = {
      name: "StudyBundle Pro", short_name: "StudyBundle", start_url: ".", display: "standalone",
      background_color: "#18181b", theme_color: "#6366f1",
      icons: [{ src: "data:image/svg+xml;utf8,<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 100 100'><rect width='100' height='100' fill='%236366f1'/><text x='50' y='65' font-size='50' text-anchor='middle' fill='white'>SB</text></svg>", sizes: "512x512", type: "image/svg+xml" }]
    };
    const blob = new Blob([JSON.stringify(manifest)], {type: 'application/json'});
    const link = document.createElement('link'); link.rel = 'manifest'; link.href = URL.createObjectURL(blob);
    document.head.appendChild(link);

    if ('serviceWorker' in navigator) {
      const swCode = `
        const CACHE_NAME = 'studybundle-pro-v5';
        self.addEventListener('install', e => { e.waitUntil(caches.open(CACHE_NAME).then(c => c.addAll(['/']))); self.skipWaiting(); });
        self.addEventListener('fetch', e => {
          if (e.request.url.startsWith('http') && e.request.method === 'GET') {
            e.respondWith(caches.match(e.request).then(res => res || fetch(e.request).then(fRes => {
              const fClone = fRes.clone(); caches.open(CACHE_NAME).then(c => c.put(e.request, fClone)); return fRes;
            })));
          }
        });
      `;
      const swBlob = new Blob([swCode], { type: 'application/javascript' });
      navigator.serviceWorker.register(URL.createObjectURL(swBlob)).catch(() => {});
    }

    window.addEventListener('beforeinstallprompt', (e) => { e.preventDefault(); setInstallPrompt(e); });
  };

  const showNotification = (msg, type = 'success') => {
    setNotification({ msg, type });
    setTimeout(() => setNotification(null), 4000);
  };

  const safeText = (text) => librariesLoaded.domPurify ? librariesLoaded.domPurify.sanitize(text) : text;

  const exportBundle = async (sectionId = null) => {
    if (!librariesLoaded.JSZip) return showNotification("Zip engine not loaded", "error");
    try {
      const [allDocs, allNotes, allSecs, allTags] = await Promise.all([
        dbAPI.getAll('documents'), dbAPI.getAll('notes'), dbAPI.getAll('sections'), dbAPI.getAll('tags')
      ]);

      let docs = allDocs; let notes = allNotes; let secs = allSecs;

      if (sectionId) {
         docs = allDocs.filter(d => d.sectionId === sectionId);
         secs = allSecs.filter(s => s.id === sectionId);
         const docIds = new Set(docs.map(d=>d.id));
         notes = allNotes.filter(n => docIds.has(n.docId) || n.sectionId === sectionId);
      }

      const manifest = { version: "5.0", appName: "StudyBundle Pro", timestamp: Date.now(), sections: secs, notes: notes, tags: allTags };
      const zip = new librariesLoaded.JSZip();
      const filesFolder = zip.folder("files");
      
      docs.forEach(doc => {
        if(doc.dataUrl) {
           const parts = doc.dataUrl.split(',');
           manifest[`doc_${doc.id}`] = { ...doc, dataUrl: null }; 
           filesFolder.file(`${doc.id}.data`, parts[1], {base64: true});
        } else {
           manifest[`doc_${doc.id}`] = doc;
        }
      });
      zip.file("manifest.json", JSON.stringify(manifest, null, 2));

      const content = await zip.generateAsync({ type: "blob", compression: "DEFLATE" });
      const url = URL.createObjectURL(content);
      const a = document.createElement('a'); a.href = url; a.download = `StudyBackup_${new Date().toISOString().split('T')[0]}.studybundle`; a.click(); URL.revokeObjectURL(url);
      await dbAPI.logAction('EXPORT_BUNDLE', `Exported ${sectionId ? 'section' : 'full package'}`);
      showNotification('Export successful');
    } catch (err) { showNotification('Export failed', 'error'); }
  };

  return (
    <AppContext.Provider value={{
      sections, setSections, activeSectionId, setActiveSectionId,
      documents, setDocuments, tags, setTags, trash, setTrash,
      loadData, theme, setTheme, notification, showNotification,
      librariesLoaded, safeText, exportBundle, installPrompt, docTexts
    }}>
      {children}
    </AppContext.Provider>
  );
}

// ==========================================
// 3. MAIN APP LAYOUT & ROUTING
// ==========================================
export default function App() {
  return <AppProvider><MainLayout /></AppProvider>;
}

function MainLayout() {
  const { theme, notification, activeSectionId, sections } = useContext(AppContext);
  const [currentView, setCurrentView] = useState('dashboard');
  const [activeDoc, setActiveDoc] = useState(null);
  const [isAdmin, setIsAdmin] = useState(false);

  useEffect(() => { document.documentElement.className = theme; }, [theme]);

  useEffect(() => {
    const handleEsc = (e) => {
      if (e.key === 'Escape') { setActiveDoc(null); if (currentView === 'workspace') setCurrentView('library'); }
    };
    window.addEventListener('keydown', handleEsc);
    return () => window.removeEventListener('keydown', handleEsc);
  }, [currentView]);

  return (
    <div className={`flex h-screen overflow-hidden ${theme === 'dark' ? 'bg-zinc-950 text-zinc-100' : 'bg-zinc-50 text-zinc-900'} font-sans transition-colors duration-300`}>
      <style>{`
        @keyframes shake { 0%, 100% { transform: translateX(0); } 25% { transform: translateX(-5px); } 50% { transform: translateX(5px); } 75% { transform: translateX(-5px); } }
        .animate-shake { animation: shake 0.4s ease-in-out; }
      `}</style>
      
      {notification && (
        <div className={`absolute top-6 left-1/2 transform -translate-x-1/2 z-[100] flex items-center gap-3 px-5 py-3 rounded-full shadow-2xl text-sm font-semibold animate-in slide-in-from-top-4 fade-in duration-300 border backdrop-blur-xl
          ${notification.type === 'error' ? 'bg-red-500/90 text-white border-red-400' : 
            notification.type === 'info' ? 'bg-blue-600/90 text-white border-blue-400' : 'bg-indigo-600/90 text-white border-indigo-400'}`}>
          {notification.type === 'error' ? <AlertTriangle size={18} /> : notification.type === 'info' ? <Activity size={18}/> : <CheckCircle2 size={18} />}
          {notification.msg}
        </div>
      )}

      <Sidebar currentView={currentView} setCurrentView={setCurrentView} />

      <main className="flex-1 flex flex-col relative overflow-hidden">
        <header className={`h-14 border-b flex items-center justify-between px-6 z-10 shrink-0
          ${theme === 'dark' ? 'bg-zinc-900/50 border-zinc-800/50 backdrop-blur-xl' : 'bg-white/50 border-zinc-200 backdrop-blur-xl'}`}>
          <div className="flex items-center gap-2">
             <div className="flex items-center text-sm font-medium opacity-70">
                <span>{currentView === 'workspace' ? 'Workspace' : currentView === 'dashboard' ? 'Overview' : currentView === 'tags' ? 'Tags' : 'Library'}</span>
                {activeDoc && <><ChevronRight size={14} className="mx-1"/> <span className="text-indigo-500 truncate max-w-[200px]">{activeDoc.title}</span></>}
             </div>
          </div>
          <div className="flex items-center gap-3">
            <GlobalSearch onSelect={(doc, targetPage, query) => { setActiveDoc({...doc, initialPage: targetPage, initialSearchQuery: query}); setCurrentView('workspace'); }} />
            <ThemeToggle />
          </div>
        </header>

        <div className="flex-1 overflow-y-auto relative scroll-smooth bg-inherit">
          {currentView === 'dashboard' && <DashboardView onOpenDoc={(doc) => { setActiveDoc(doc); setCurrentView('workspace'); }} />}
          {currentView === 'library' && <LibraryView onOpenDoc={(doc) => { setActiveDoc(doc); setCurrentView('workspace'); }} />}
          {currentView === 'tags' && <TagsManagerView />}
          {currentView === 'workspace' && activeDoc && <WorkspaceView doc={activeDoc} onClose={() => { setActiveDoc(null); setCurrentView('library'); }} />}
          {currentView === 'admin' && <AdminView isAdmin={isAdmin} setIsAdmin={setIsAdmin} />}
        </div>
      </main>
    </div>
  );
}

// ==========================================
// 4. SIDEBAR 
// ==========================================
function Sidebar({ currentView, setCurrentView }) {
  const { sections, activeSectionId, setActiveSectionId, theme, loadData, showNotification } = useContext(AppContext);
  const [isCreatingSection, setIsCreatingSection] = useState(false);
  const [newSectionName, setNewSectionName] = useState('');
  const [showEmojiPicker, setShowEmojiPicker] = useState(false);
  const [selectedEmoji, setSelectedEmoji] = useState('📁');

  const handleCreateSection = async (e) => {
    if (e.key === 'Enter' && newSectionName.trim()) {
      const sanitized = newSectionName.trim().substring(0, 50);
      const newSec = { id: crypto.randomUUID(), name: sanitized, color: '#6366f1', icon: selectedEmoji, order: sections.length, pinned: false, archived: false };
      await dbAPI.save('sections', newSec);
      await dbAPI.logAction('CREATE_SECTION', `Created section: ${newSec.name}`);
      setNewSectionName(''); setIsCreatingSection(false); setShowEmojiPicker(false);
      loadData(); showNotification('Workspace created 🚀');
    }
  };

  const handleDragStart = (e, id) => e.dataTransfer.setData('sectionId', id);
  const handleDrop = async (e, targetId) => {
    const draggedId = e.dataTransfer.getData('sectionId');
    if (draggedId === targetId) return;
    const newSections = [...sections];
    const draggedIdx = newSections.findIndex(s => s.id === draggedId);
    const targetIdx = newSections.findIndex(s => s.id === targetId);
    const [draggedItem] = newSections.splice(draggedIdx, 1);
    newSections.splice(targetIdx, 0, draggedItem);
    for (let i = 0; i < newSections.length; i++) {
      if (newSections[i].order !== i) { newSections[i].order = i; await dbAPI.save('sections', newSections[i]); }
    }
    loadData();
  };

  const pinnedSections = sections.filter(s => s.pinned && !s.archived);
  const activeSections = sections.filter(s => !s.pinned && !s.archived);

  return (
    <aside className={`w-64 flex flex-col border-r z-20 shrink-0 transition-colors
      ${theme === 'dark' ? 'bg-zinc-950 border-zinc-800/60' : 'bg-zinc-50 border-zinc-200'}`}>
      <div className="h-14 flex items-center gap-3 px-5 border-b border-transparent shrink-0">
        <div className="w-7 h-7 rounded-lg bg-indigo-500 flex items-center justify-center text-white shadow-lg shadow-indigo-500/20">
          <Book size={16} strokeWidth={2.5} />
        </div>
        <h1 className="font-bold tracking-tight text-sm">StudyBundle Pro</h1>
      </div>
      
      <div className="flex-1 overflow-y-auto py-4 px-3 space-y-6 scrollbar-hide">
        <div className="space-y-0.5">
          <NavItem icon={<LayoutDashboard size={16} />} label="Overview" active={currentView === 'dashboard'} onClick={() => setCurrentView('dashboard')} />
          <NavItem icon={<FileText size={16} />} label="All Files" active={currentView === 'library' && activeSectionId === 'all'} onClick={() => { setActiveSectionId('all'); setCurrentView('library'); }} />
          <NavItem icon={<Star size={16} />} label="Favorites" active={currentView === 'library' && activeSectionId === 'favorites'} onClick={() => { setActiveSectionId('favorites'); setCurrentView('library'); }} />
          <NavItem icon={<Tag size={16} />} label="Tags & Labels" active={currentView === 'tags'} onClick={() => setCurrentView('tags')} />
        </div>

        {pinnedSections.length > 0 && (
          <div>
            <div className="px-2 mb-2 text-[11px] font-semibold tracking-wider text-zinc-500 uppercase flex items-center gap-1">
              <Pin size={12}/> Pinned
            </div>
            <div className="space-y-0.5">
              {pinnedSections.map(sec => <SectionItem key={sec.id} section={sec} active={currentView === 'library' && activeSectionId === sec.id} onClick={() => { setActiveSectionId(sec.id); setCurrentView('library'); }} />)}
            </div>
          </div>
        )}

        <div>
          <div className="flex items-center justify-between px-2 mb-2 group">
            <span className="text-[11px] font-semibold tracking-wider text-zinc-500 uppercase">Workspaces</span>
            <button onClick={() => setIsCreatingSection(true)} className="opacity-0 group-hover:opacity-100 p-1 hover:bg-zinc-800 rounded text-zinc-400 transition-all"><Plus size={14} /></button>
          </div>
          <div className="space-y-0.5">
            {activeSections.map(sec => (
              <div key={sec.id} draggable onDragStart={(e) => handleDragStart(e, sec.id)} onDragOver={e=>e.preventDefault()} onDrop={(e) => handleDrop(e, sec.id)}>
                <SectionItem section={sec} active={currentView === 'library' && activeSectionId === sec.id} onClick={() => { setActiveSectionId(sec.id); setCurrentView('library'); }} />
              </div>
            ))}
            
            {isCreatingSection && (
              <div className="px-2 py-1.5 flex items-center gap-2 relative">
                <button onClick={()=>setShowEmojiPicker(!showEmojiPicker)} className="text-sm hover:scale-110 transition-transform">{selectedEmoji}</button>
                {showEmojiPicker && (
                  <div className={`absolute left-0 top-8 z-50 p-2 rounded-lg border shadow-xl grid grid-cols-5 gap-1 ${theme === 'dark' ? 'bg-zinc-900 border-zinc-700' : 'bg-white border-zinc-200'}`}>
                    {PREDEFINED_EMOJIS.map(em => (
                      <button key={em} onClick={()=>{setSelectedEmoji(em); setShowEmojiPicker(false);}} className="hover:bg-zinc-800 p-1 rounded">{em}</button>
                    ))}
                  </div>
                )}
                <input autoFocus type="text" value={newSectionName} onChange={(e) => setNewSectionName(e.target.value)} onKeyDown={handleCreateSection} placeholder="Name..."
                  className={`w-full bg-transparent text-sm outline-none ${theme === 'dark' ? 'text-zinc-200' : 'text-zinc-800'}`} />
                <button onClick={() => setIsCreatingSection(false)} className="text-zinc-500 hover:text-red-500"><X size={14}/></button>
              </div>
            )}
          </div>
        </div>
      </div>

      <div className="p-3 border-t border-zinc-800/50 shrink-0">
        <NavItem icon={<ShieldAlert size={16} />} label="System Admin" active={currentView === 'admin'} onClick={() => setCurrentView('admin')} />
      </div>
    </aside>
  );
}

function NavItem({ icon, label, active, onClick }) {
  const { theme } = useContext(AppContext);
  return (
    <button onClick={onClick} className={`w-full flex items-center gap-3 px-3 py-1.5 rounded-md text-sm font-medium transition-all
        ${active ? (theme === 'dark' ? 'bg-zinc-800/80 text-white' : 'bg-zinc-200 text-zinc-900') : (theme === 'dark' ? 'text-zinc-400 hover:bg-zinc-900 hover:text-zinc-200' : 'text-zinc-600 hover:bg-zinc-100 hover:text-zinc-900')}`}>
      <span className={active ? 'text-indigo-400' : 'opacity-70'}>{icon}</span>{label}
    </button>
  );
}

function SectionItem({ section, active, onClick }) {
  const { theme, loadData, exportBundle } = useContext(AppContext);
  const [showMenu, setShowMenu] = useState(false);
  const fileInputRef = useRef();

  const togglePin = async (e) => { e.stopPropagation(); await dbAPI.save('sections', { ...section, pinned: !section.pinned }); loadData(); setShowMenu(false); };
  const toggleArchive = async (e) => { e.stopPropagation(); await dbAPI.save('sections', { ...section, archived: !section.archived }); loadData(); setShowMenu(false); };
  const handleDelete = async (e) => { e.stopPropagation(); await dbAPI.softDelete('sections', section.id); loadData(); setShowMenu(false); };
  const handleExport = async (e) => { e.stopPropagation(); exportBundle(section.id); setShowMenu(false); };
  
  const handleCoverUpload = (e) => {
    e.stopPropagation();
    const file = e.target.files[0];
    if(file && file.type.startsWith('image/')) {
       const reader = new FileReader();
       reader.onload = async (ev) => {
          await dbAPI.save('sections', { ...section, coverImage: ev.target.result });
          loadData(); setShowMenu(false);
       };
       reader.readAsDataURL(file);
    }
  };

  return (
    <div className="relative group">
      <button onClick={onClick} className={`w-full flex items-center gap-3 px-3 py-1.5 rounded-md text-sm transition-all
          ${active ? (theme === 'dark' ? 'bg-zinc-800/80 text-white' : 'bg-zinc-200 text-zinc-900') : (theme === 'dark' ? 'text-zinc-400 hover:bg-zinc-900' : 'text-zinc-600 hover:bg-zinc-100')}`}>
        
        {section.coverImage ? (
           <div className="w-4 h-4 rounded overflow-hidden shrink-0"><img src={section.coverImage} className="w-full h-full object-cover opacity-80"/></div>
        ) : <span>{section.icon || '📁'}</span>}
        
        <span className="truncate flex-1 text-left">{section.name}</span>
        <div className="w-2 h-2 rounded-full opacity-50 group-hover:opacity-100 transition-opacity shrink-0" style={{ backgroundColor: section.color }} />
      </button>

      <button onClick={(e) => { e.stopPropagation(); setShowMenu(!showMenu); }} className="absolute right-1 top-1.5 opacity-0 group-hover:opacity-100 p-1 rounded hover:bg-zinc-700/50">
        <MoreVertical size={14} className="text-zinc-400"/>
      </button>

      {showMenu && (
        <div className="absolute right-0 top-8 w-44 z-[60] rounded-lg shadow-xl border bg-zinc-900 border-zinc-800 py-1" onMouseLeave={() => setShowMenu(false)}>
          <button onClick={togglePin} className="w-full text-left px-4 py-1.5 text-xs text-zinc-300 hover:bg-zinc-800 flex items-center gap-2"><Pin size={12}/> {section.pinned ? 'Unpin' : 'Pin'}</button>
          <button onClick={toggleArchive} className="w-full text-left px-4 py-1.5 text-xs text-zinc-300 hover:bg-zinc-800 flex items-center gap-2"><Archive size={12}/> {section.archived ? 'Unarchive' : 'Archive'}</button>
          <button onClick={(e)=>{ e.stopPropagation(); fileInputRef.current?.click(); }} className="w-full text-left px-4 py-1.5 text-xs text-zinc-300 hover:bg-zinc-800 flex items-center gap-2"><ImagePlus size={12}/> Set Cover Image</button>
          <input type="file" ref={fileInputRef} className="hidden" accept="image/*" onChange={handleCoverUpload} />
          <button onClick={handleExport} className="w-full text-left px-4 py-1.5 text-xs text-indigo-300 hover:bg-zinc-800 flex items-center gap-2"><DownloadCloud size={12}/> Export Section</button>
          <button onClick={handleDelete} className="w-full text-left px-4 py-1.5 text-xs text-red-400 hover:bg-zinc-800 flex items-center gap-2"><Trash2 size={12}/> Delete</button>
        </div>
      )}
    </div>
  );
}

function GlobalSearch({ onSelect }) {
  const { documents, docTexts, theme, safeText } = useContext(AppContext);
  const [query, setQuery] = useState('');
  const [results, setResults] = useState([]);
  const [isOpen, setIsOpen] = useState(false);

  useEffect(() => {
    const handler = setTimeout(() => {
      if (query.trim().length > 1) {
        const q = query.toLowerCase();
        const filtered = documents.map(d => {
          let matchSource = null;
          let targetPage = null;
          
          if (safeText(d.title).toLowerCase().includes(q)) matchSource = 'Title';
          else if (d.description && safeText(d.description).toLowerCase().includes(q)) matchSource = 'Description';
          else if (d.tags && d.tags.some(t => safeText(t.name).toLowerCase().includes(q))) matchSource = 'Tag';
          else {
            const textRecord = docTexts.find(t => t.id === d.id);
            if (textRecord) {
               const matchIndex = textRecord.text.toLowerCase().indexOf(q);
               if (matchIndex !== -1) {
                  matchSource = `In Document Text`;
                  targetPage = textRecord.pageMap ? Object.keys(textRecord.pageMap).find(p => textRecord.pageMap[p].toLowerCase().includes(q)) : null;
               }
            }
          }
          if (matchSource) return { ...d, matchSource, targetPage };
          return null;
        }).filter(Boolean).slice(0, 10);
        setResults(filtered);
      } else {
        setResults([]);
      }
    }, 300);
    return () => clearTimeout(handler);
  }, [query, documents, docTexts, safeText]);

  return (
    <div className="relative z-50">
      <div className={`flex items-center gap-2 px-3 py-1.5 rounded-md border transition-colors
        ${theme === 'dark' ? 'bg-zinc-900 border-zinc-700/50 focus-within:border-indigo-500/50' : 'bg-zinc-100 border-zinc-200 focus-within:border-indigo-400'}`}>
        <Search size={14} className="text-zinc-500" />
        <input 
          id="global-search-input" type="text" placeholder="Search files, text, tags (Cmd+K)..."
          value={query} onChange={(e) => { setQuery(e.target.value); setIsOpen(true); }}
          onFocus={() => setIsOpen(true)} onBlur={() => setTimeout(() => setIsOpen(false), 200)}
          className="bg-transparent border-none outline-none text-sm w-56 placeholder:text-zinc-500"
        />
        {query && <button onClick={()=>setQuery('')} className="text-zinc-500 hover:text-white"><X size={14}/></button>}
      </div>

      {isOpen && query.trim().length > 1 && (
        <div className={`absolute top-full right-0 mt-2 w-96 rounded-lg border shadow-2xl z-[100] overflow-hidden max-h-[400px] overflow-y-auto
          ${theme === 'dark' ? 'bg-zinc-900 border-zinc-800' : 'bg-white border-zinc-200'}`}>
          {results.length > 0 ? results.map(res => (
            <div key={res.id} onMouseDown={() => onSelect(res, res.targetPage, query)} className={`px-4 py-3 flex items-start gap-3 cursor-pointer border-b last:border-0
              ${theme === 'dark' ? 'border-zinc-800 hover:bg-zinc-800/50' : 'border-zinc-100 hover:bg-zinc-50'}`}>
              <div className="p-2 rounded bg-indigo-500/10 text-indigo-500 mt-1">
                {res.type === 'link' ? <Link2 size={14} /> : res.type === 'image' ? <ImgIcon size={14} /> : <FileText size={14} />}
              </div>
              <div className="flex-1 min-w-0">
                <p className="text-sm font-medium truncate">{safeText(res.title)}</p>
                <p className="text-xs text-indigo-400 mt-0.5 font-medium">{res.matchSource} {res.targetPage ? `(Page ${res.targetPage})` : ''}</p>
              </div>
            </div>
          )) : (
             <div className="p-6 text-center text-zinc-500 text-sm">No results found for "{query}"</div>
          )}
        </div>
      )}
    </div>
  );
}

function ThemeToggle() {
  const { theme, setTheme } = useContext(AppContext);
  return (
    <button onClick={() => setTheme(theme === 'dark' ? 'light' : 'dark')}
      className={`p-2 rounded-md transition-colors ${theme === 'dark' ? 'hover:bg-zinc-800 text-zinc-400' : 'hover:bg-zinc-200 text-zinc-600'}`}>
      {theme === 'dark' ? <Sun size={16} /> : <Moon size={16} />}
    </button>
  );
}

// ==========================================
// 5. TAGS MANAGER VIEW
// ==========================================
function TagsManagerView() {
  const { tags, loadData, theme, showNotification } = useContext(AppContext);
  const [newTagName, setNewTagName] = useState('');
  const [newTagColor, setNewTagColor] = useState('#6366f1');

  const addTag = async () => {
    if(!newTagName.trim()) return;
    await dbAPI.save('tags', { id: crypto.randomUUID(), name: newTagName.trim(), color: newTagColor });
    setNewTagName(''); loadData(); showNotification('Tag created');
  };

  const deleteTag = async (id) => {
    await dbAPI.delete('tags', id); loadData(); showNotification('Tag deleted');
  };

  return (
    <div className="max-w-4xl mx-auto p-8 animate-in fade-in">
       <h2 className="text-2xl font-bold mb-6">Manage Tags</h2>
       <div className={`p-6 rounded-xl border mb-8 flex gap-4 items-center ${theme === 'dark' ? 'bg-zinc-900/50 border-zinc-800' : 'bg-white border-zinc-200'}`}>
          <input type="color" value={newTagColor} onChange={e=>setNewTagColor(e.target.value)} className="w-10 h-10 rounded cursor-pointer bg-transparent border-0" />
          <input type="text" placeholder="Tag Name..." value={newTagName} onChange={e=>setNewTagName(e.target.value)} 
            className={`flex-1 px-4 py-2 rounded-lg outline-none border ${theme==='dark'?'bg-zinc-950 border-zinc-800':'bg-zinc-50 border-zinc-300'}`} />
          <button onClick={addTag} className="px-6 py-2 bg-indigo-600 hover:bg-indigo-700 text-white font-medium rounded-lg">Add Tag</button>
       </div>

       <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
          {tags.map(t => (
             <div key={t.id} className={`p-4 rounded-xl border flex justify-between items-center ${theme === 'dark' ? 'bg-zinc-900 border-zinc-800' : 'bg-white border-zinc-200'}`}>
                <div className="flex items-center gap-2">
                   <div className="w-3 h-3 rounded-full" style={{backgroundColor: t.color}}></div>
                   <span className="font-medium text-sm">{t.name}</span>
                </div>
                <button onClick={()=>deleteTag(t.id)} className="text-zinc-500 hover:text-red-500 p-1"><Trash2 size={14}/></button>
             </div>
          ))}
          {tags.length === 0 && <p className="text-zinc-500 col-span-full text-center p-8">No tags created yet.</p>}
       </div>
    </div>
  );
}


// ==========================================
// 6. DASHBOARD VIEW
// ==========================================
function DashboardView({ onOpenDoc }) {
  const { documents, sections, theme, installPrompt } = useContext(AppContext);
  const recentDocs = [...documents].sort((a,b) => b.createdAt - a.createdAt).slice(0, 4);

  return (
    <div className="max-w-5xl mx-auto p-8 animate-in fade-in slide-in-from-bottom-4 duration-500">
      <div className="h-40 w-full rounded-2xl mb-8 bg-gradient-to-r from-indigo-500/20 to-purple-500/20 border border-indigo-500/10 flex flex-col items-center justify-center overflow-hidden relative">
          <div className="absolute inset-0 backdrop-blur-[2px]"></div>
          <h1 className="text-4xl font-bold tracking-tight text-transparent bg-clip-text bg-gradient-to-r from-indigo-400 to-purple-400 z-10 mb-2">StudyBundle Pro</h1>
          {installPrompt && (
             <button onClick={()=>installPrompt.prompt()} className="z-10 bg-indigo-600 hover:bg-indigo-700 text-white px-4 py-1.5 rounded-full text-xs font-bold uppercase tracking-wider shadow-lg">Install App</button>
          )}
      </div>

      <div className="grid grid-cols-1 md:grid-cols-4 gap-4 mb-10">
        <StatCard title="Total Files" value={documents.length} icon={<FileArchive size={20} />} color="indigo" />
        <StatCard title="Workspaces" value={sections.length} icon={<FolderOpen size={20} />} color="emerald" />
        <StatCard title="Favorites" value={documents.filter(d=>d.isFavorite).length} icon={<Star size={20} />} color="amber" />
        <StatCard title="Study Hours" value="-" icon={<Clock size={20} />} color="blue" />
      </div>

      <div>
        <h3 className="text-lg font-semibold mb-4">Recent Materials</h3>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          {recentDocs.length > 0 ? recentDocs.map(doc => (
            <DocCard key={doc.id} doc={doc} onClick={() => onOpenDoc(doc)} />
          )) : (
            <div className="col-span-full p-8 text-center border-2 border-dashed rounded-xl border-zinc-700/50 text-zinc-500">No recent documents.</div>
          )}
        </div>
      </div>
    </div>
  );
}

function StatCard({ title, value, icon, color }) {
  const { theme } = useContext(AppContext);
  const colorMap = { indigo: 'text-indigo-500 bg-indigo-500/10', emerald: 'text-emerald-500 bg-emerald-500/10', amber: 'text-amber-500 bg-amber-500/10', blue: 'text-blue-500 bg-blue-500/10' };
  return (
    <div className={`p-5 rounded-xl border flex items-start gap-4 transition-all ${theme === 'dark' ? 'bg-zinc-900/50 border-zinc-800/80 hover:bg-zinc-900' : 'bg-white border-zinc-200 hover:shadow-md'}`}>
      <div className={`p-3 rounded-lg ${colorMap[color]}`}>{icon}</div>
      <div><p className={`text-xs font-medium uppercase tracking-wider mb-1 ${theme === 'dark' ? 'text-zinc-500' : 'text-zinc-400'}`}>{title}</p><p className="text-2xl font-bold">{value}</p></div>
    </div>
  );
}

// ==========================================
// 7. LIBRARY & FILE MANAGER (With Drag-Drop Reordering)
// ==========================================
function LibraryView({ onOpenDoc }) {
  const { documents, activeSectionId, sections, tags, theme, loadData, showNotification, librariesLoaded, safeText } = useContext(AppContext);
  const [viewMode, setViewMode] = useState('grid');
  const [sortBy, setSortBy] = useState('date'); 
  const [filterTag, setFilterTag] = useState('');
  const [isDraggingOverall, setIsDraggingOverall] = useState(false);
  const [draggedDocId, setDraggedDocId] = useState(null); // File manual reordering
  const [uploadProgress, setUploadProgress] = useState(null); 
  const fileInputRef = useRef(null);

  let filteredDocs = documents;
  if (activeSectionId === 'favorites') filteredDocs = documents.filter(d => d.isFavorite);
  else if (activeSectionId !== 'all') filteredDocs = documents.filter(d => d.sectionId === activeSectionId);
  if (filterTag) filteredDocs = filteredDocs.filter(d => d.tags && d.tags.some(t => t.id === filterTag));

  const sortedDocs = [...filteredDocs].sort((a, b) => {
    if (sortBy === 'order') return (a.order || 0) - (b.order || 0);
    if (sortBy === 'date') return b.createdAt - a.createdAt;
    if (sortBy === 'name') return safeText(a.title).localeCompare(safeText(b.title));
    if (sortBy === 'size') return (b.size || 0) - (a.size || 0);
    return 0;
  });

  // Handle Drag to Reorder Files
  const handleDragStartDoc = (e, id) => {
     e.stopPropagation();
     e.dataTransfer.setData('text/plain', id);
     setDraggedDocId(id);
  };
  const handleDropDoc = async (e, targetId) => {
     e.stopPropagation(); e.preventDefault();
     if(draggedDocId === targetId || !draggedDocId) { setDraggedDocId(null); return; }

     const newDocs = [...sortedDocs];
     const draggedIdx = newDocs.findIndex(d => d.id === draggedDocId);
     const targetIdx = newDocs.findIndex(d => d.id === targetId);
     const [draggedItem] = newDocs.splice(draggedIdx, 1);
     newDocs.splice(targetIdx, 0, draggedItem);

     // Save new order to DB
     for(let i=0; i<newDocs.length; i++) {
        if(newDocs[i].order !== i) {
           newDocs[i].order = i;
           await dbAPI.save('documents', newDocs[i]);
        }
     }
     
     setSortBy('order');
     loadData();
     setDraggedDocId(null);
  };

  const MAX_FILE_SIZE = 100 * 1024 * 1024; // 100MB

  const extractTextFromPDFAsync = async (docId, dataUrl) => {
     if(!librariesLoaded.pdfjs) return;
     try {
        const base64Marker = ';base64,';
        const base64Index = dataUrl.indexOf(base64Marker) + base64Marker.length;
        const raw = window.atob(dataUrl.substring(base64Index));
        const uint8Array = new Uint8Array(raw.length);
        for (let i = 0; i < raw.length; i++) uint8Array[i] = raw.charCodeAt(i);
        
        const pdf = await librariesLoaded.pdfjs.getDocument({ data: uint8Array }).promise;
        let fullText = ''; let pageMap = {}; 
        
        for(let i=1; i<=pdf.numPages; i++) {
            const page = await pdf.getPage(i);
            const textContent = await page.getTextContent();
            const pageText = textContent.items.map(s => s.str).join(' ');
            fullText += pageText + ' '; pageMap[i] = pageText;
        }
        await dbAPI.save('document_text', { id: docId, text: fullText, pageMap });
     } catch (err) { console.warn("Background text extraction failed", err); }
  };

  const handleFiles = async (files) => {
    if (!files || files.length === 0) return;
    for (let i = 0; i < files.length; i++) {
      const file = files[i];
      if (file.size > MAX_FILE_SIZE) { showNotification(`File ${file.name} is too large (>100MB).`, 'error'); continue; }

      let type = 'unknown';
      if (file.type.includes('pdf')) type = 'pdf';
      else if (file.type.includes('image')) type = 'image';
      else type = 'other';

      setUploadProgress(10);
      const reader = new FileReader();
      reader.onprogress = (e) => { if(e.lengthComputable) setUploadProgress(Math.round((e.loaded / e.total) * 100)); };
      reader.onload = async (event) => {
        const sanitizedTitle = safeText(file.name.replace(/\.[^/.]+$/, "").substring(0, 100));
        const newId = crypto.randomUUID();
        const doc = {
          id: newId, sectionId: (activeSectionId === 'all' || activeSectionId === 'favorites') ? 'default' : activeSectionId,
          title: sanitizedTitle, dataUrl: event.target.result, createdAt: Date.now(), size: file.size, type, isFavorite: false, tags: [], order: documents.length
        };
        await dbAPI.save('documents', doc);
        await dbAPI.logAction('UPLOAD_FILE', `Uploaded ${sanitizedTitle}`);
        
        if (type === 'pdf') { setTimeout(() => extractTextFromPDFAsync(newId, event.target.result), 1000); }

        if (i === files.length - 1) { setUploadProgress(null); loadData(); showNotification('Upload complete'); }
      };
      reader.readAsDataURL(file);
    }
  };

  const activeSec = sections.find(s => s.id === activeSectionId);
  const headerStyle = activeSec?.coverImage ? { backgroundImage: `url(${activeSec.coverImage})`, backgroundSize: 'cover', backgroundPosition: 'center' } : {};

  const renderList = () => {
     if (sortedDocs.length === 0) {
        return (
          <div className="h-full flex flex-col items-center justify-center opacity-50">
            <FolderOpen size={48} className="mb-4 text-indigo-500/50" />
            <p className="text-lg font-medium">This workspace is empty.</p>
          </div>
        );
     }
     
     if (viewMode === 'list' && librariesLoaded.Virtuoso && sortBy !== 'order') {
        const Virtuoso = librariesLoaded.Virtuoso;
        return (
           <Virtuoso style={{ height: '100%' }} totalCount={sortedDocs.length}
             itemContent={(index) => <div className="py-1 px-4"><DocCard doc={sortedDocs[index]} viewMode="list" onClick={() => onOpenDoc(sortedDocs[index])} /></div>}
           />
        );
     }

     return (
        <div className={`p-8 ${viewMode === 'grid' ? "grid grid-cols-2 md:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5 gap-5" : "flex flex-col gap-2"}`}>
          {sortedDocs.map(doc => (
            <div key={doc.id} draggable onDragStart={(e) => handleDragStartDoc(e, doc.id)} onDragOver={(e)=>e.preventDefault()} onDrop={(e) => handleDropDoc(e, doc.id)}>
               <DocCard doc={doc} viewMode={viewMode} onClick={() => onOpenDoc(doc)} />
            </div>
          ))}
        </div>
     );
  };

  return (
    <div className={`h-full flex flex-col transition-colors ${isDraggingOverall ? (theme==='dark' ? 'bg-indigo-900/10' : 'bg-indigo-50') : ''}`}
      onDragOver={(e)=>{e.preventDefault(); setIsDraggingOverall(true);}} onDragLeave={(e)=>{e.preventDefault(); setIsDraggingOverall(false);}} onDrop={(e)=>{e.preventDefault(); setIsDraggingOverall(false); handleFiles(e.dataTransfer.files);}} >
      
      {uploadProgress !== null && (
        <div className="absolute top-0 left-0 w-full h-1 bg-zinc-800 z-50"><div className="h-full bg-indigo-500 transition-all duration-300" style={{width: `${uploadProgress}%`}}></div></div>
      )}

      <div className={`px-8 py-6 border-b shrink-0 flex items-end justify-between relative ${theme === 'dark' ? 'border-zinc-800/50' : 'border-zinc-200'}`}>
        {activeSec?.coverImage && <div className="absolute inset-0 opacity-20" style={headerStyle}></div>}
        <div className="relative z-10">
          <div className="flex items-center gap-3 mb-2">
            <span className="text-2xl">{activeSec?.icon || (activeSectionId === 'favorites' ? '⭐' : '📁')}</span>
            <h2 className="text-2xl font-bold tracking-tight">{activeSectionId === 'all' ? 'All Files' : activeSectionId === 'favorites' ? 'Favorites' : safeText(activeSec?.name)}</h2>
          </div>
          <div className={`flex items-center gap-4 text-sm ${theme === 'dark' ? 'text-zinc-400' : 'text-zinc-600'}`}>
            <span>{sortedDocs.length} items</span>
            <select className="bg-transparent border-none outline-none font-medium cursor-pointer" onChange={(e) => setSortBy(e.target.value)} value={sortBy}>
              <option value="date">Sort by Date</option><option value="order">Custom Order</option><option value="name">Sort by Name</option><option value="size">Sort by Size</option>
            </select>
            <select className="bg-transparent border-none outline-none font-medium cursor-pointer max-w-[120px] truncate" onChange={(e) => setFilterTag(e.target.value)} value={filterTag}>
              <option value="">All Tags</option>{tags.map(t=><option key={t.id} value={t.id}>{t.name}</option>)}
            </select>
          </div>
        </div>

        <div className="flex items-center gap-3 relative z-10">
          <div className={`flex p-1 rounded-lg border ${theme === 'dark' ? 'bg-zinc-900 border-zinc-800' : 'bg-zinc-100 border-zinc-200'}`}>
            <button onClick={() => setViewMode('grid')} className={`p-1.5 rounded-md ${viewMode === 'grid' ? (theme==='dark'?'bg-zinc-800':'bg-white shadow-sm') : 'opacity-50'}`}><LayoutDashboard size={14}/></button>
            <button onClick={() => setViewMode('list')} className={`p-1.5 rounded-md ${viewMode === 'list' ? (theme==='dark'?'bg-zinc-800':'bg-white shadow-sm') : 'opacity-50'}`}><List size={14}/></button>
          </div>
          <button onClick={() => fileInputRef.current?.click()} className="flex items-center gap-2 bg-indigo-600 hover:bg-indigo-700 text-white px-4 py-2 rounded-lg font-medium text-sm transition-all shadow-sm">
            <Upload size={16} /> Upload
          </button>
          <input type="file" multiple ref={fileInputRef} className="hidden" accept=".pdf,image/*" onChange={(e) => handleFiles(e.target.files)} />
        </div>
      </div>

      <div className="flex-1 overflow-hidden relative z-0 bg-inherit">
        {isDraggingOverall && (
          <div className="absolute inset-0 z-50 flex items-center justify-center bg-indigo-500/10 backdrop-blur-sm border-2 border-indigo-500 border-dashed rounded-xl m-4 pointer-events-none">
            <div className="text-center text-indigo-500"><Upload size={48} className="mx-auto mb-4 animate-bounce" /><h3 className="text-xl font-bold">Drop files to upload</h3><p className="text-sm mt-2">Max size: 100MB per file</p></div>
          </div>
        )}
        {renderList()}
      </div>
    </div>
  );
}

function DocCard({ doc, viewMode = 'grid', onClick }) {
  const { theme, tags, loadData, showNotification, safeText } = useContext(AppContext);
  const [desc, setDesc] = useState(doc.description || '');
  const [isEditingDesc, setIsEditingDesc] = useState(false);
  const [showTagMenu, setShowTagMenu] = useState(false);
  
  const handleDelete = async (e) => { e.stopPropagation(); await dbAPI.softDelete('documents', doc.id); loadData(); showNotification('File moved to trash'); };
  const toggleFavorite = async (e) => { e.stopPropagation(); await dbAPI.save('documents', { ...doc, isFavorite: !doc.isFavorite }); loadData(); };
  const saveDescription = async (e) => { e.stopPropagation(); await dbAPI.save('documents', { ...doc, description: safeText(desc) }); setIsEditingDesc(false); loadData(); };
  
  const toggleTag = async (e, tag) => {
     e.stopPropagation();
     const existing = doc.tags || [];
     const isApplied = existing.find(t=>t.id===tag.id);
     const newTags = isApplied ? existing.filter(t=>t.id!==tag.id) : [...existing, tag];
     await dbAPI.save('documents', { ...doc, tags: newTags }); loadData();
  };

  const getIcon = () => {
    switch(doc.type) {
      case 'pdf': return <FileText className="text-red-400" />;
      case 'image': return <ImageIcon className="text-emerald-400" />;
      case 'link': return <Link2 className="text-blue-400" />;
      default: return <FileText className="text-indigo-400" />;
    }
  };

  if (viewMode === 'list') {
    return (
      <div onClick={onClick} className={`flex items-center gap-4 p-3 rounded-xl border cursor-pointer transition-all group relative
          ${theme === 'dark' ? 'bg-zinc-900/40 border-zinc-800/80 hover:bg-zinc-800' : 'bg-white border-zinc-200 hover:shadow-sm'}`}>
        <button onClick={toggleFavorite} className={`p-1 ${doc.isFavorite ? 'text-yellow-500' : 'text-zinc-600 hover:text-yellow-500'}`}><Star size={16} fill={doc.isFavorite ? 'currentColor' : 'none'} /></button>
        <div className="p-2 rounded bg-zinc-800/50 shrink-0">{getIcon()}</div>
        <div className="flex-1 min-w-0">
           <span className="font-medium text-sm truncate block">{safeText(doc.title)}</span>
           {doc.description && <span className="text-xs text-zinc-500 truncate block">{safeText(doc.description)}</span>}
        </div>
        
        <div className="flex items-center gap-1 shrink-0">
          {doc.tags?.map(t => <span key={t.id} className="w-2 h-2 rounded-full" style={{backgroundColor: t.color}} title={t.name}/>)}
        </div>
        <span className="text-xs text-zinc-500 w-24 text-right shrink-0">{new Date(doc.createdAt).toLocaleDateString()}</span>
        <div className="flex gap-1 shrink-0 opacity-0 group-hover:opacity-100 transition-opacity">
           <button onClick={(e)=>{e.stopPropagation(); setShowTagMenu(!showTagMenu);}} className="p-1.5 hover:text-indigo-400"><Tag size={14}/></button>
           <button onClick={handleDelete} className="p-1.5 hover:text-red-500"><Trash2 size={14} /></button>
        </div>
        {/* Tag Menu Overlay */}
        {showTagMenu && (
           <div className={`absolute right-10 top-10 z-50 p-2 w-48 rounded-lg shadow-xl border ${theme==='dark'?'bg-zinc-900 border-zinc-700':'bg-white border-zinc-200'}`} onMouseLeave={()=>setShowTagMenu(false)}>
              <div className="text-xs font-semibold mb-2 px-1 opacity-50">Assign Tags</div>
              {tags.map(t => {
                 const isApplied = (doc.tags||[]).some(dt=>dt.id===t.id);
                 return <button key={t.id} onClick={(e)=>toggleTag(e, t)} className="w-full text-left px-2 py-1.5 text-xs hover:bg-zinc-800 flex items-center justify-between rounded">
                   <div className="flex items-center gap-2"><div className="w-2 h-2 rounded-full" style={{backgroundColor:t.color}}></div>{t.name}</div>
                   {isApplied && <CheckCircle2 size={12} className="text-indigo-400"/>}
                 </button>
              })}
           </div>
        )}
      </div>
    );
  }

  return (
    <div onClick={onClick} className={`relative flex flex-col rounded-2xl border cursor-pointer transition-all duration-300 group overflow-hidden h-full
        ${theme === 'dark' ? 'bg-zinc-900/40 border-zinc-800/80 hover:bg-zinc-800 hover:border-zinc-700' : 'bg-white border-zinc-200 hover:shadow-2xl hover:-translate-y-1'}`}>
      
      {(doc.thumbnailUrl || doc.type === 'image') ? (
        <div className="h-32 w-full bg-zinc-950 overflow-hidden relative border-b border-zinc-800">
           <img src={doc.thumbnailUrl || doc.dataUrl} alt="thumb" className="w-full h-full object-cover opacity-80 group-hover:scale-105 transition-transform duration-500" />
           <div className="absolute top-2 left-2 p-1.5 bg-black/60 rounded-md backdrop-blur-md">{getIcon()}</div>
        </div>
      ) : (
        <div className="h-32 w-full flex items-center justify-center bg-zinc-900/50 border-b border-zinc-800/50">
           <div className="scale-150 opacity-80 group-hover:opacity-100 transition-opacity drop-shadow-2xl">{getIcon()}</div>
        </div>
      )}

      <div className="absolute top-2 right-2 flex gap-1 opacity-0 group-hover:opacity-100 transition-opacity z-10">
        <button onClick={toggleFavorite} className={`p-1.5 rounded-lg backdrop-blur-md shadow-lg ${doc.isFavorite ? 'text-yellow-500 bg-zinc-900/80' : 'text-zinc-300 bg-zinc-900/80 hover:text-yellow-400'}`}>
          <Star size={14} fill={doc.isFavorite ? 'currentColor' : 'none'} />
        </button>
        <button onClick={(e)=>{e.stopPropagation(); setShowTagMenu(!showTagMenu);}} className="p-1.5 rounded-lg backdrop-blur-md bg-zinc-900/80 shadow-lg text-zinc-300 hover:text-indigo-400">
          <Tag size={14} />
        </button>
        <button onClick={handleDelete} className="p-1.5 rounded-lg backdrop-blur-md bg-zinc-900/80 shadow-lg text-zinc-300 hover:text-red-500">
          <Trash2 size={14} />
        </button>
      </div>

      {showTagMenu && (
         <div className={`absolute right-2 top-10 z-[60] p-2 w-40 rounded-lg shadow-xl border ${theme==='dark'?'bg-zinc-900 border-zinc-700':'bg-white border-zinc-200'}`} onMouseLeave={()=>setShowTagMenu(false)}>
            {tags.map(t => {
               const isApplied = (doc.tags||[]).some(dt=>dt.id===t.id);
               return <button key={t.id} onClick={(e)=>toggleTag(e, t)} className="w-full text-left px-2 py-1 text-[10px] hover:bg-zinc-800 flex items-center justify-between rounded">
                 <div className="flex items-center gap-2"><div className="w-2 h-2 rounded-full" style={{backgroundColor:t.color}}></div>{t.name}</div>
                 {isApplied && <CheckCircle2 size={10} className="text-indigo-400"/>}
               </button>
            })}
         </div>
      )}

      <div className="p-4 flex-1 flex flex-col">
        <h4 className="font-semibold text-sm line-clamp-2 leading-snug mb-1">{safeText(doc.title)}</h4>
        
        {isEditingDesc ? (
           <input autoFocus type="text" value={desc} onChange={e=>setDesc(e.target.value)} onBlur={saveDescription} onKeyDown={e => e.key === 'Enter' && saveDescription(e)} onClick={e=>e.stopPropagation()}
             className="text-xs bg-zinc-950 border border-indigo-500 outline-none p-1 rounded w-full mb-2" />
        ) : (
           <p onClick={(e)=>{e.stopPropagation(); setIsEditingDesc(true);}} className="text-xs text-zinc-500 line-clamp-1 mb-2 hover:text-indigo-400 min-h-[16px]">
              {safeText(doc.description) || <span className="opacity-0 group-hover:opacity-50 italic">Add description...</span>}
           </p>
        )}

        {doc.tags?.length > 0 && (
          <div className="flex flex-wrap gap-1 mt-auto pb-2">
            {doc.tags.map(t => <span key={t.id} className="text-[9px] font-bold px-1.5 py-0.5 rounded uppercase tracking-wider" style={{backgroundColor: `${t.color}20`, color: t.color}}>{t.name}</span>)}
          </div>
        )}
        
        <div className={`mt-auto pt-3 border-t flex justify-between items-center text-[10px] uppercase tracking-wider font-semibold ${theme === 'dark' ? 'border-zinc-800/80 text-zinc-600' : 'border-zinc-100 text-zinc-400'}`}>
          <span>{doc.type}</span><span>{doc.size ? (doc.size / 1024 / 1024).toFixed(1) + ' MB' : ''}</span>
        </div>
      </div>
    </div>
  );
}

// ==========================================
// 8. WORKSPACE (PDF Viewer & Rich Notes)
// ==========================================
function WorkspaceView({ doc, onClose }) {
  const { theme, safeText } = useContext(AppContext);
  const [layout, setLayout] = useState('split'); 

  return (
    <div className="h-full flex flex-col absolute inset-0 z-30 animate-in slide-in-from-right-8 duration-300 bg-inherit">
      <div className={`h-12 border-b flex items-center justify-between px-4 shrink-0 shadow-sm z-10 ${theme === 'dark' ? 'bg-zinc-950 border-zinc-800' : 'bg-zinc-50 border-zinc-200'}`}>
        <div className="flex items-center gap-3">
          <button onClick={onClose} className="p-1.5 hover:bg-zinc-800 hover:text-white text-zinc-500 rounded-md transition-colors"><ChevronLeft size={18} /></button>
          <span className="font-semibold text-sm truncate max-w-sm">{safeText(doc.title)}</span>
          {doc.isFavorite && <Star size={14} className="text-yellow-500" fill="currentColor"/>}
        </div>
        <div className="flex items-center gap-1 bg-zinc-900/50 p-1 rounded-lg border border-zinc-800">
          <button onClick={()=>setLayout('file-only')} className={`p-1.5 rounded ${layout==='file-only'?'bg-zinc-800 text-white shadow-sm':'text-zinc-500'}`}><Maximize2 size={14}/></button>
          <button onClick={()=>setLayout('split')} className={`p-1.5 rounded ${layout==='split'?'bg-zinc-800 text-white shadow-sm':'text-zinc-500'}`}><LayoutDashboard size={14}/></button>
          <button onClick={()=>setLayout('notes-only')} className={`p-1.5 rounded ${layout==='notes-only'?'bg-zinc-800 text-white shadow-sm':'text-zinc-500'}`}><AlignLeft size={14}/></button>
        </div>
      </div>

      <div className="flex-1 flex overflow-hidden">
        {layout !== 'notes-only' && (
          <div className={`flex-1 relative ${layout === 'split' ? (theme==='dark'?'border-r border-zinc-800':'border-r border-zinc-200') : ''}`}>
            {doc.type === 'pdf' ? (
              <AdvancedPDFViewer doc={doc} />
            ) : doc.type === 'image' ? (
              <div className="w-full h-full flex items-center justify-center p-8 bg-zinc-950"><img src={doc.dataUrl} alt="Preview" className="max-w-full max-h-full object-contain rounded shadow-2xl" /></div>
            ) : (
              <div className="w-full h-full flex items-center justify-center"><p className="text-zinc-500">Preview not available.</p></div>
            )}
          </div>
        )}

        {layout !== 'file-only' && (
          <div className={`${layout === 'split' ? 'w-[450px]' : 'flex-1'} flex flex-col bg-inherit`}>
            <RichNotesEditor doc={doc} />
          </div>
        )}
      </div>
    </div>
  );
}

// ----------------------------------------------------
// 8A. ADVANCED PDF.js VIEWER WITH IN-PDF SEARCH, TOC & BOOKMARKS
// ----------------------------------------------------
function AdvancedPDFViewer({ doc }) {
  const { librariesLoaded, showNotification } = useContext(AppContext);
  const canvasRef = useRef(null);
  const textLayerRef = useRef(null);
  const [pdfDoc, setPdfDoc] = useState(null);
  const [pageNum, setPageNum] = useState(doc.initialPage ? parseInt(doc.initialPage) : (doc.lastPage || 1));
  const [numPages, setNumPages] = useState(0);
  const [scale, setScale] = useState(doc.lastZoom || 1.2);
  const [loading, setLoading] = useState(true);
  
  // Sidebar State (Annotations | Bookmarks | TOC)
  const [sidebarTab, setSidebarTab] = useState('annotations'); 
  const [annotations, setAnnotations] = useState([]);
  const [bookmarks, setBookmarks] = useState([]);
  const [toc, setToc] = useState([]);
  
  // Annotation Form State
  const [showAnnotationPopup, setShowAnnotationPopup] = useState(false);
  const [popupPos, setPopupPos] = useState({x:0, y:0});
  const [selectedText, setSelectedText] = useState('');
  const [annotationNote, setAnnotationNote] = useState('');

  // In-PDF Search State
  const [searchQuery, setSearchQuery] = useState(doc.initialSearchQuery || '');
  const [searchTriggered, setSearchTriggered] = useState(!!doc.initialSearchQuery);
  const [showSearchBar, setShowSearchBar] = useState(!!doc.initialSearchQuery);

  // Load PDF Document & Metadata
  useEffect(() => {
    if (!librariesLoaded.pdfjs || !doc.dataUrl) return;
    const loadPDF = async () => {
      try {
        setLoading(true);
        const base64Marker = ';base64,';
        const base64Index = doc.dataUrl.indexOf(base64Marker) + base64Marker.length;
        const raw = window.atob(doc.dataUrl.substring(base64Index));
        const uint8Array = new Uint8Array(raw.length);
        for (let i = 0; i < raw.length; i++) uint8Array[i] = raw.charCodeAt(i);
        
        const loadingTask = librariesLoaded.pdfjs.getDocument({ data: uint8Array });
        const pdf = await loadingTask.promise;
        setPdfDoc(pdf); setNumPages(pdf.numPages);
        
        // Load TOC
        const outline = await pdf.getOutline();
        setToc(outline || []);
        
        loadMetadata();
      } catch(err) { showNotification("Failed to render PDF engine.", "error"); } finally { setLoading(false); }
    };
    loadPDF();
  }, [doc.id, librariesLoaded.pdfjs]);

  const loadMetadata = async () => {
     const allAnnos = await dbAPI.getAll('annotations');
     setAnnotations(allAnnos.filter(a => a.docId === doc.id));
     const allBookmarks = await dbAPI.getAll('bookmarks');
     setBookmarks(allBookmarks.filter(b => b.docId === doc.id));
  };

  useEffect(() => {
    const handler = setTimeout(async () => {
      await dbAPI.save('documents', { ...doc, lastPage: pageNum, lastZoom: scale });
    }, 1000);
    return () => clearTimeout(handler);
  }, [pageNum, scale, doc]);

  // Render Page & Text Layer (with manual DOM search highlighting)
  useEffect(() => {
    if (!pdfDoc || !canvasRef.current || !textLayerRef.current) return;
    let renderTask = null;

    const renderPage = async () => {
      try {
        const page = await pdfDoc.getPage(pageNum);
        const viewport = page.getViewport({ scale });
        const canvas = canvasRef.current;
        const context = canvas.getContext('2d');
        canvas.height = viewport.height; canvas.width = viewport.width;

        // Render Canvas
        renderTask = page.render({ canvasContext: context, viewport: viewport });
        await renderTask.promise;

        // Render Transparent Text Layer
        const textContent = await page.getTextContent();
        const textLayerDiv = textLayerRef.current;
        textLayerDiv.innerHTML = '';
        textLayerDiv.style.height = viewport.height + 'px';
        textLayerDiv.style.width = viewport.width + 'px';
        textLayerDiv.style.setProperty('--scale-factor', scale);

        await librariesLoaded.pdfjs.renderTextLayer({
            textContentSource: textContent, container: textLayerDiv, viewport: viewport, textDivs: []
        }).promise;

        // Apply Search Highlights manually to the text layer
        if (searchQuery && searchTriggered) {
           const regex = new RegExp(`(${searchQuery})`, 'gi');
           let firstMatch = null;
           Array.from(textLayerDiv.childNodes).forEach(node => {
              if (node.nodeType === Node.ELEMENT_NODE && node.tagName === 'SPAN') {
                 if (regex.test(node.textContent)) {
                     node.innerHTML = node.textContent.replace(regex, '<mark class="bg-yellow-400/80 text-black rounded px-0.5" style="border-radius:2px;">$1</mark>');
                     if (!firstMatch) firstMatch = node;
                 }
              }
           });
           // Scroll to first match
           if (firstMatch) {
              setTimeout(()=>firstMatch.scrollIntoView({ behavior: 'smooth', block: 'center' }), 100);
           }
        }
      } catch(e) { if(e.name !== 'RenderingCancelledException') console.error(e); }
    };

    renderPage();
    return () => { if(renderTask) renderTask.cancel(); };
  }, [pdfDoc, pageNum, scale, searchTriggered]);

  const handleMouseUp = () => {
     const selection = window.getSelection();
     if(selection && selection.toString().trim().length > 0) {
        const range = selection.getRangeAt(0);
        const rect = range.getBoundingClientRect();
        const wrapperRect = textLayerRef.current.getBoundingClientRect();
        setPopupPos({ x: rect.left - wrapperRect.left + (rect.width/2), y: rect.top - wrapperRect.top - 40 });
        setSelectedText(selection.toString());
        setShowAnnotationPopup(true);
     } else {
        setShowAnnotationPopup(false);
     }
  };

  const saveAnnotation = async (color) => {
     if(!selectedText) return;
     const newAnno = { id: crypto.randomUUID(), docId: doc.id, pageNum, textSnippet: selectedText, note: annotationNote, color, createdAt: Date.now() };
     await dbAPI.save('annotations', newAnno);
     setShowAnnotationPopup(false); setAnnotationNote('');
     loadMetadata(); window.getSelection().removeAllRanges();
  };

  const saveBookmark = async () => {
     const title = prompt(`Enter a name for Page ${pageNum} Bookmark:`, `Page ${pageNum}`);
     if(!title) return;
     await dbAPI.save('bookmarks', { id: crypto.randomUUID(), docId: doc.id, pageNum, title, createdAt: Date.now() });
     loadMetadata(); showNotification('Bookmark saved');
  };
  
  const handleTocClick = async (dest) => {
      try {
         let resolvedDest = dest;
         if (typeof dest === 'string') resolvedDest = await pdfDoc.getDestination(dest);
         if (Array.isArray(resolvedDest)) {
            const pageIndex = await pdfDoc.getPageIndex(resolvedDest[0]);
            setPageNum(pageIndex + 1);
         }
      } catch(e) { console.warn('Could not navigate TOC', e); }
  };

  const renderToc = (items) => {
     return (
        <ul className="pl-3 space-y-1 border-l border-zinc-800 ml-1 mt-1">
           {items.map((item, idx) => (
              <li key={idx}>
                 <button onClick={()=>handleTocClick(item.dest)} className="text-xs text-zinc-400 hover:text-indigo-400 text-left block w-full truncate">{item.title}</button>
                 {item.items && item.items.length > 0 && renderToc(item.items)}
              </li>
           ))}
        </ul>
     );
  };

  return (
    <div className="relative w-full h-full bg-zinc-900 flex flex-col overflow-hidden">
      
      {/* In-PDF Search Bar */}
      {showSearchBar && (
        <div className="absolute top-4 right-4 z-40 bg-zinc-900/90 backdrop-blur-md border border-zinc-700 p-2 rounded-lg shadow-2xl flex items-center gap-2">
           <Search size={14} className="text-zinc-500" />
           <input type="text" placeholder="Find in page..." value={searchQuery} autoFocus
             onChange={(e)=>{ setSearchQuery(e.target.value); setSearchTriggered(false); }}
             onKeyDown={(e)=>{ if(e.key === 'Enter') setSearchTriggered(true); }}
             className="bg-transparent border-none outline-none text-sm w-40 text-white" />
           <button onClick={()=>setSearchTriggered(true)} className="px-2 py-1 bg-indigo-600 text-white text-xs rounded hover:bg-indigo-700">Find</button>
           <button onClick={()=>{setShowSearchBar(false); setSearchQuery(''); setSearchTriggered(false);}} className="text-zinc-500 hover:text-white p-1"><X size={14}/></button>
        </div>
      )}

      {/* PDF Toolbar Bottom */}
      <div className="absolute bottom-6 left-1/2 transform -translate-x-1/2 flex items-center gap-2 bg-zinc-950/90 backdrop-blur-md p-2 rounded-2xl border border-zinc-800 shadow-2xl z-40">
         <button onClick={()=>setShowSearchBar(!showSearchBar)} className={`p-2 rounded-xl text-white ${showSearchBar?'bg-indigo-600':'hover:bg-zinc-800'}`}><Search size={16}/></button>
         <div className="w-px h-6 bg-zinc-800 mx-1"></div>
         
         <button onClick={()=>setPageNum(p => Math.max(1, p-1))} disabled={pageNum<=1} className="p-2 hover:bg-zinc-800 rounded-xl disabled:opacity-50 text-white"><ChevronLeft size={18}/></button>
         <span className="text-xs font-mono font-medium px-2 text-zinc-300">Page {pageNum} / {numPages}</span>
         <button onClick={()=>setPageNum(p => Math.min(numPages, p+1))} disabled={pageNum>=numPages} className="p-2 hover:bg-zinc-800 rounded-xl disabled:opacity-50 text-white"><ChevronLeft size={18} className="rotate-180"/></button>
         <div className="w-px h-6 bg-zinc-800 mx-1"></div>
         <button onClick={()=>setScale(s => Math.max(0.5, s - 0.2))} className="p-2 hover:bg-zinc-800 rounded-xl text-white"><ZoomOut size={16}/></button>
         <button onClick={()=>setScale(s => Math.min(3, s + 0.2))} className="p-2 hover:bg-zinc-800 rounded-xl text-white"><ZoomIn size={16}/></button>
         <div className="w-px h-6 bg-zinc-800 mx-1"></div>
         <button onClick={saveBookmark} title="Bookmark this page" className="p-2 hover:bg-yellow-500/20 text-yellow-500 rounded-xl"><Bookmark size={16}/></button>
      </div>

      {/* PDF Viewport */}
      <div className="flex-1 overflow-auto flex justify-center p-8 relative scroll-smooth bg-zinc-950">
        {loading ? (
          <div className="text-zinc-500 flex flex-col items-center justify-center gap-4 animate-pulse h-full">
             <File size={48} className="opacity-20"/><p>Rendering PDF Engine...</p>
          </div>
        ) : (
          <div className="relative shadow-2xl bg-white" onMouseUp={handleMouseUp}>
             <canvas ref={canvasRef} className="block" />
             {/* PDF.js Text Layer Overlay */}
             <div ref={textLayerRef} className="textLayer absolute top-0 left-0 opacity-20 pointer-events-auto selection:bg-indigo-500/30" style={{color: 'transparent'}} />
             
             {/* Annotation Popup */}
             {showAnnotationPopup && (
                <div className="absolute z-50 bg-zinc-900 border border-zinc-700 p-3 rounded-lg shadow-2xl flex flex-col gap-2 transform -translate-x-1/2" 
                     style={{left: popupPos.x, top: popupPos.y}}>
                   <input type="text" placeholder="Add sticky note..." value={annotationNote} onChange={e=>setAnnotationNote(e.target.value)} 
                     className="text-xs px-2 py-1 bg-zinc-800 rounded text-white outline-none w-48" autoFocus />
                   <div className="flex gap-2 justify-center mt-1">
                      {['#fbbf24', '#34d399', '#f87171', '#60a5fa'].map(color => (
                        <button key={color} onClick={()=>saveAnnotation(color)} className="w-5 h-5 rounded-full hover:scale-110" style={{backgroundColor: color}}></button>
                      ))}
                   </div>
                </div>
             )}
          </div>
        )}
      </div>

      {/* Sidebar - Metadata (Absolute Overlay left) */}
      <div className="absolute left-4 top-4 bottom-24 w-64 bg-zinc-900/80 backdrop-blur-md rounded-xl border border-zinc-800 flex flex-col overflow-hidden opacity-0 hover:opacity-100 transition-opacity z-30">
         <div className="flex border-b border-zinc-800 text-xs font-semibold">
            <button onClick={()=>setSidebarTab('annotations')} className={`flex-1 p-2 text-center border-b-2 ${sidebarTab==='annotations'?'border-indigo-500 text-white':'border-transparent text-zinc-500 hover:text-zinc-300'}`}>Notes</button>
            <button onClick={()=>setSidebarTab('bookmarks')} className={`flex-1 p-2 text-center border-b-2 ${sidebarTab==='bookmarks'?'border-yellow-500 text-white':'border-transparent text-zinc-500 hover:text-zinc-300'}`}>B-Marks</button>
            <button onClick={()=>setSidebarTab('toc')} className={`flex-1 p-2 text-center border-b-2 ${sidebarTab==='toc'?'border-emerald-500 text-white':'border-transparent text-zinc-500 hover:text-zinc-300'}`}>TOC</button>
         </div>
         
         <div className="flex-1 overflow-y-auto p-3">
            {sidebarTab === 'annotations' && (
               <div className="space-y-3">
                  {annotations.map(anno => (
                     <div key={anno.id} className="bg-zinc-800/50 p-2 rounded-lg border-l-4 cursor-pointer hover:bg-zinc-800" style={{borderLeftColor: anno.color}} onClick={()=>setPageNum(anno.pageNum)}>
                        <div className="text-[10px] text-zinc-500 mb-1 flex justify-between"><span>Page {anno.pageNum}</span> <button onClick={async (e)=>{e.stopPropagation(); await dbAPI.delete('annotations', anno.id); loadMetadata();}} className="hover:text-red-400"><X size={10}/></button></div>
                        <p className="text-xs italic text-zinc-400 line-clamp-2">"{anno.textSnippet}"</p>
                        {anno.note && <p className="text-xs text-white mt-1 bg-zinc-900/50 p-1.5 rounded">{anno.note}</p>}
                     </div>
                  ))}
                  {annotations.length===0 && <p className="text-xs text-zinc-600 text-center mt-4">Select text to annotate.</p>}
               </div>
            )}
            
            {sidebarTab === 'bookmarks' && (
               <div className="space-y-2">
                  {bookmarks.map(bm => (
                     <div key={bm.id} onClick={()=>setPageNum(bm.pageNum)} className="flex items-center justify-between p-2 rounded bg-zinc-800/50 hover:bg-zinc-800 cursor-pointer border border-zinc-800 hover:border-yellow-500/50">
                        <div className="flex items-center gap-2 text-sm text-zinc-300"><Bookmark size={14} className="text-yellow-500"/> {bm.title}</div>
                        <button onClick={async (e)=>{e.stopPropagation(); await dbAPI.delete('bookmarks', bm.id); loadMetadata();}} className="text-zinc-500 hover:text-red-400"><X size={14}/></button>
                     </div>
                  ))}
                  {bookmarks.length===0 && <p className="text-xs text-zinc-600 text-center mt-4">No bookmarks yet.</p>}
               </div>
            )}

            {sidebarTab === 'toc' && (
               <div className="text-sm">
                  {toc.length > 0 ? (
                     <div className="space-y-1">
                        {toc.map((item, idx) => (
                           <div key={idx}>
                              <button onClick={()=>handleTocClick(item.dest)} className="text-xs font-medium text-zinc-300 hover:text-indigo-400 text-left block w-full truncate">{item.title}</button>
                              {item.items && item.items.length > 0 && renderToc(item.items)}
                           </div>
                        ))}
                     </div>
                  ) : <p className="text-xs text-zinc-600 text-center mt-4">No Table of Contents found in this PDF.</p>}
               </div>
            )}
         </div>
      </div>
      
      {/* Required style for highlighting marker */}
      <style>{`mark { background-color: rgba(250, 204, 21, 0.7) !important; color: inherit; padding: 0 2px; border-radius: 3px; }`}</style>
    </div>
  );
}

// ----------------------------------------------------
// 8B. RICH NOTES & FLASHCARDS EDITOR
// ----------------------------------------------------
function RichNotesEditor({ doc }) {
  const { theme, showNotification, librariesLoaded } = useContext(AppContext);
  const [notes, setNotes] = useState([]);
  const [mode, setMode] = useState('notes'); 
  const [isSaving, setIsSaving] = useState(false);
  const editorRef = useRef(null);

  useEffect(() => { loadNotes(); }, [doc.id]);

  const loadNotes = async () => {
    const data = await dbAPI.getAll('notes');
    setNotes(data.filter(n => n.docId === doc.id).sort((a,b)=>b.updatedAt - a.updatedAt));
  };

  const handleFormat = (command) => { document.execCommand(command, false, null); editorRef.current.focus(); };

  const handleSaveNote = async () => {
    let html = editorRef.current.innerHTML;
    if (!html || html === '<br>') return;
    setIsSaving(true);
    
    if (librariesLoaded.domPurify) html = librariesLoaded.domPurify.sanitize(html);
    if (librariesLoaded.katex) {
       html = html.replace(/\$\$(.*?)\$\$/g, (match, math) => {
         try { return librariesLoaded.katex.renderToString(math, { throwOnError: false }); } catch (e) { return match; }
       });
    }

    const note = { id: crypto.randomUUID(), docId: doc.id, sectionId: doc.sectionId, type: 'note', content: html, updatedAt: Date.now() };
    await dbAPI.save('notes', note);
    editorRef.current.innerHTML = ''; loadNotes(); setTimeout(() => setIsSaving(false), 500); 
  };

  return (
    <div className="flex-1 flex flex-col h-full bg-inherit">
      <div className={`flex items-center gap-2 px-4 py-2 border-b text-sm font-medium ${theme === 'dark' ? 'border-zinc-800' : 'border-zinc-200'}`}>
         <button onClick={()=>setMode('notes')} className={`px-4 py-1.5 rounded-full transition-colors ${mode === 'notes' ? 'bg-indigo-500/20 text-indigo-500' : 'text-zinc-500 hover:bg-zinc-800'}`}>Notes</button>
         <button onClick={()=>setMode('flashcards')} className={`px-4 py-1.5 rounded-full transition-colors ${mode === 'flashcards' ? 'bg-purple-500/20 text-purple-500' : 'text-zinc-500 hover:bg-zinc-800'}`}>Flashcards</button>
      </div>

      {mode === 'notes' ? (
        <>
          <div className={`flex-1 overflow-y-auto p-5 space-y-4 ${theme === 'dark' ? 'bg-zinc-950/30' : 'bg-zinc-50/50'}`}>
            {notes.filter(n=>n.type==='note').map(note => (
              <div key={note.id} className={`p-4 rounded-2xl border group relative shadow-sm ${theme === 'dark' ? 'bg-zinc-900/80 border-zinc-800' : 'bg-white border-zinc-200'}`}>
                <button onClick={async () => { await dbAPI.softDelete('notes', note.id); loadNotes(); }} className="absolute top-2 right-2 opacity-0 group-hover:opacity-100 p-1 text-zinc-500 hover:text-red-500 rounded bg-zinc-900 backdrop-blur-md"><Trash2 size={14} /></button>
                <div className="text-[10px] font-bold uppercase tracking-wider mb-2 opacity-40">{new Date(note.updatedAt).toLocaleTimeString([], {hour: '2-digit', minute:'2-digit'})}</div>
                <div className="prose prose-sm dark:prose-invert max-w-none focus:outline-none" dangerouslySetInnerHTML={{ __html: note.content }} />
              </div>
            ))}
          </div>

          <div className={`p-4 border-t shrink-0 ${theme === 'dark' ? 'bg-zinc-950 border-zinc-800' : 'bg-white border-zinc-200'}`}>
            <div className="flex justify-between items-center mb-2">
              <div className="flex items-center gap-1 bg-zinc-800/30 p-1 rounded-lg w-fit border border-zinc-800">
                <button onClick={() => handleFormat('bold')} className="p-1.5 rounded-md hover:bg-zinc-700 text-zinc-400 hover:text-white" title="Cmd+B"><Bold size={14}/></button>
                <button onClick={() => handleFormat('italic')} className="p-1.5 rounded-md hover:bg-zinc-700 text-zinc-400 hover:text-white" title="Cmd+I"><Italic size={14}/></button>
                <button onClick={() => handleFormat('underline')} className="p-1.5 rounded-md hover:bg-zinc-700 text-zinc-400 hover:text-white" title="Cmd+U"><Underline size={14}/></button>
                <div className="w-px h-4 bg-zinc-700 mx-1"></div>
                <button onClick={() => handleFormat('insertUnorderedList')} className="p-1.5 rounded-md hover:bg-zinc-700 text-zinc-400 hover:text-white"><List size={14}/></button>
              </div>
              <span className={`text-xs font-medium transition-opacity ${isSaving ? 'opacity-100 text-indigo-500' : 'opacity-0'}`}>Saving...</span>
            </div>
            
            <div ref={editorRef} contentEditable
              className={`w-full min-h-[120px] max-h-[300px] overflow-y-auto p-4 rounded-xl border focus:ring-2 focus:ring-indigo-500 outline-none text-sm transition-all shadow-inner
                ${theme === 'dark' ? 'bg-zinc-900 border-zinc-800 text-zinc-100' : 'bg-zinc-50 border-zinc-300 text-zinc-900'}`}
              placeholder="Type notes... use $$equation$$ for math."
              onKeyDown={(e) => { 
                if (e.ctrlKey || e.metaKey) {
                   if (e.key === 'Enter' || e.key === 's') { e.preventDefault(); handleSaveNote(); }
                   if (e.key === 'b') { e.preventDefault(); handleFormat('bold'); }
                   if (e.key === 'i') { e.preventDefault(); handleFormat('italic'); }
                   if (e.key === 'u') { e.preventDefault(); handleFormat('underline'); }
                }
              }}
            />
            <div className="flex justify-between items-center mt-3">
              <span className="text-xs text-zinc-500">Cmd/Ctrl + Enter to save</span>
              <button onClick={handleSaveNote} disabled={isSaving} className="flex items-center gap-2 bg-indigo-600 hover:bg-indigo-700 text-white px-5 py-2 rounded-xl font-medium text-sm transition-colors shadow-lg shadow-indigo-500/20 disabled:opacity-50">
                <Save size={16} /> Save Note
              </button>
            </div>
          </div>
        </>
      ) : (
        <FlashcardSystem doc={doc} notes={notes} reload={loadNotes} />
      )}
    </div>
  );
}

// ----------------------------------------------------
// 8C. FLASHCARD DECK SYSTEM
// ----------------------------------------------------
function FlashcardSystem({ doc, notes, reload }) {
  const { theme } = useContext(AppContext);
  const flashcards = notes.filter(n => n.type === 'flashcard');
  const [front, setFront] = useState('');
  const [back, setBack] = useState('');
  const [currentIndex, setCurrentIndex] = useState(0);
  const [isFlipped, setIsFlipped] = useState(false);

  const saveFlashcard = async () => {
    if(!front.trim() || !back.trim()) return;
    await dbAPI.save('notes', { id: crypto.randomUUID(), docId: doc.id, sectionId: doc.sectionId, type: 'flashcard', front, back, updatedAt: Date.now() });
    setFront(''); setBack(''); reload();
  };

  return (
    <div className="flex-1 flex flex-col h-full">
      <div className={`p-4 border-b ${theme === 'dark' ? 'border-zinc-800' : 'border-zinc-200'}`}>
         <input type="text" placeholder="Front (Question)" value={front} onChange={e=>setFront(e.target.value)} className="w-full bg-transparent border-b border-zinc-700 p-2 mb-2 text-sm outline-none focus:border-indigo-500" />
         <input type="text" placeholder="Back (Answer)" value={back} onChange={e=>setBack(e.target.value)} className="w-full bg-transparent border-b border-zinc-700 p-2 mb-3 text-sm outline-none focus:border-purple-500" />
         <button onClick={saveFlashcard} className="w-full py-2 bg-zinc-800 hover:bg-zinc-700 rounded-lg text-sm font-medium">Add Flashcard</button>
      </div>

      <div className="flex-1 flex flex-col items-center justify-center p-8 perspective-1000">
         {flashcards.length === 0 ? <p className="text-zinc-500">No flashcards created yet.</p> : (
           <div className="w-full max-w-sm">
             <div className="relative w-full h-64 cursor-pointer transform-style-3d transition-transform duration-500" style={{ transform: isFlipped ? 'rotateY(180deg)' : 'none' }} onClick={() => setIsFlipped(!isFlipped)}>
                <div className="absolute inset-0 backface-hidden bg-indigo-600 rounded-3xl p-6 flex items-center justify-center text-center shadow-2xl border border-indigo-500/50">
                   <h3 className="text-2xl font-bold text-white">{flashcards[currentIndex].front}</h3><span className="absolute bottom-4 text-xs text-indigo-300 font-medium tracking-widest uppercase">Click to flip</span>
                </div>
                <div className="absolute inset-0 backface-hidden bg-purple-600 rounded-3xl p-6 flex items-center justify-center text-center shadow-2xl border border-purple-500/50" style={{ transform: 'rotateY(180deg)' }}>
                   <p className="text-xl font-medium text-white">{flashcards[currentIndex].back}</p>
                </div>
             </div>
             <div className="flex justify-between items-center mt-8">
               <button onClick={()=>{setCurrentIndex(i=>Math.max(0, i-1)); setIsFlipped(false);}} disabled={currentIndex===0} className="p-2 bg-zinc-800 rounded-full disabled:opacity-30"><ChevronLeft/></button>
               <span className="text-sm font-mono text-zinc-500">{currentIndex + 1} / {flashcards.length}</span>
               <button onClick={()=>{setCurrentIndex(i=>Math.min(flashcards.length-1, i+1)); setIsFlipped(false);}} disabled={currentIndex===flashcards.length-1} className="p-2 bg-zinc-800 rounded-full disabled:opacity-30"><ChevronLeft className="rotate-180"/></button>
             </div>
           </div>
         )}
      </div>
      <style>{`.perspective-1000 { perspective: 1000px; } .transform-style-3d { transform-style: preserve-3d; } .backface-hidden { backface-visibility: hidden; }`}</style>
    </div>
  );
}

// ==========================================
// 9. PROFESSIONAL ADMIN & BUNDLER (Import/Export ZIP)
// ==========================================
function AdminView({ isAdmin, setIsAdmin }) {
  const { theme, documents, trash, loadData, showNotification, librariesLoaded, exportBundle } = useContext(AppContext);
  const [pin, setPin] = useState('');
  const [logs, setLogs] = useState([]);
  const [isProcessing, setIsProcessing] = useState(false);
  const [authError, setAuthError] = useState(false);
  const importInputRef = useRef(null);

  useEffect(() => { if (isAdmin) dbAPI.getAll('logs').then(l => setLogs(l.sort((a,b)=>b.timestamp-a.timestamp))); }, [isAdmin]);

  const handleLogin = (e) => {
    e.preventDefault();
    if (pin === 'ADMIN2026') { setIsAdmin(true); setAuthError(false); }
    else { setPin(''); setAuthError(true); showNotification('Access Denied', 'error'); setTimeout(() => setAuthError(false), 500); }
  };

  const handleImport = async (e) => {
    const file = e.target.files[0];
    if(!file) return;
    setIsProcessing(true);
    
    try {
      const zip = await librariesLoaded.JSZip.loadAsync(file);
      const manifestStr = await zip.file("manifest.json").async("string");
      const manifest = JSON.parse(manifestStr);

      if(!manifest.version || !manifest.sections) throw new Error("Invalid structure"); // Security Check

      for (const s of manifest.sections || []) await dbAPI.save('sections', s);
      for (const n of manifest.notes || []) await dbAPI.save('notes', n);
      for (const t of manifest.tags || []) await dbAPI.save('tags', t);

      const filesFolder = zip.folder("files");
      for (const key of Object.keys(manifest)) {
         if (key.startsWith('doc_')) {
            const docMeta = manifest[key];
            if (docMeta.url) await dbAPI.save('documents', docMeta);
            else {
               const binaryFile = filesFolder.file(`${docMeta.id}.data`);
               if (binaryFile) {
                  const base64 = await binaryFile.async("base64");
                  const mime = docMeta.type === 'pdf' ? 'application/pdf' : 'image/jpeg';
                  docMeta.dataUrl = `data:${mime};base64,${base64}`;
                  await dbAPI.save('documents', docMeta);
               }
            }
         }
      }

      await dbAPI.logAction('IMPORT_BUNDLE', 'Imported data from .studybundle');
      loadData(); showNotification('Import successful!', 'success');
    } catch (err) { showNotification('Invalid or corrupted .studybundle format', 'error'); } 
    finally { setIsProcessing(false); }
  };

  const emptyTrash = async () => {
    if(confirm('Permanently delete all items in trash?')) {
       for(const item of trash) await dbAPI.delete('trash', item.id);
       loadData(); showNotification('Trash emptied');
    }
  };

  if (!isAdmin) {
    return (
      <div className="h-full flex items-center justify-center bg-inherit">
        <form onSubmit={handleLogin} className={`p-8 rounded-2xl border shadow-2xl max-w-sm w-full ${authError ? 'animate-shake border-red-500' : ''} ${theme === 'dark' ? 'bg-zinc-900 border-zinc-800' : 'bg-white border-zinc-200'}`}>
          <ShieldAlert size={48} className="mx-auto mb-6 text-indigo-500" />
          <h2 className="text-xl font-bold text-center mb-6">Admin & System Configuration</h2>
          <input type="password" autoFocus placeholder="Enter PIN (ADMIN2026)" value={pin} onChange={e => setPin(e.target.value)}
            className={`w-full text-center tracking-[0.5em] px-4 py-3 rounded-lg mb-4 outline-none border focus:border-indigo-500 ${theme === 'dark' ? 'bg-zinc-950 border-zinc-700' : 'bg-zinc-50 border-zinc-300'}`} />
          <button type="submit" className="w-full bg-indigo-600 hover:bg-indigo-700 text-white py-3 rounded-lg font-medium transition-colors shadow-lg">Authenticate</button>
        </form>
      </div>
    );
  }

  const totalSize = documents.reduce((acc, doc) => acc + (doc.size || 0), 0);

  return (
    <div className="p-8 max-w-5xl mx-auto animate-in fade-in pb-20">
      <div className="flex justify-between items-center mb-8 border-b pb-4 border-zinc-800/50">
        <div><h2 className="text-3xl font-bold tracking-tight">System Admin</h2><p className="text-zinc-500 mt-1">Data mobility, Trash, and Security Audit</p></div>
        <button onClick={() => setIsAdmin(false)} className="flex items-center gap-2 px-4 py-2 bg-red-500/10 text-red-500 rounded-lg font-medium"><LogOut size={16} /> Lock</button>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-6 mb-8">
        <div className={`p-6 rounded-xl border ${theme === 'dark' ? 'bg-zinc-900/50 border-zinc-800' : 'bg-white border-zinc-200'}`}>
          <h3 className="font-semibold mb-4 flex items-center gap-2">Storage (IndexedDB v5)</h3>
          <div className="space-y-4">
            <div className="flex justify-between text-sm"><span className="text-zinc-500">Binary Blobs Size</span><span className="font-mono">{(totalSize / 1024 / 1024).toFixed(2)} MB</span></div>
            <div className="flex justify-between text-sm"><span className="text-zinc-500">Indexed Documents</span><span className="font-mono">{documents.length} objects</span></div>
            <div className="w-full bg-zinc-800 rounded-full h-2 mt-4 overflow-hidden"><div className="bg-indigo-500 h-2 rounded-full" style={{ width: `${Math.min((totalSize / (100 * 1024 * 1024)) * 100, 100)}%` }}></div></div>
          </div>
        </div>

        <div className={`p-6 rounded-xl border ${theme === 'dark' ? 'bg-zinc-900/50 border-zinc-800' : 'bg-white border-zinc-200'}`}>
          <h3 className="font-semibold mb-4 flex items-center gap-2"><Settings size={18} /> Engine Controls</h3>
          <div className="space-y-3">
            <button onClick={()=>exportBundle()} disabled={isProcessing} className="w-full flex items-center justify-between p-3 rounded-lg bg-indigo-500/10 text-indigo-400 hover:bg-indigo-500/20 border border-indigo-500/20">
              <span className="flex items-center gap-2"><Download size={16}/> {isProcessing ? 'Compressing...' : 'Export FULL .studybundle'}</span>
            </button>
            <button onClick={()=>importInputRef.current?.click()} disabled={isProcessing} className="w-full flex items-center justify-between p-3 rounded-lg bg-emerald-500/10 text-emerald-400 hover:bg-emerald-500/20 border border-emerald-500/20">
              <span className="flex items-center gap-2"><Upload size={16}/> {isProcessing ? 'Extracting...' : 'Import .studybundle'}</span>
            </button>
            <input type="file" ref={importInputRef} className="hidden" accept=".studybundle,.zip" onChange={handleImport} />
          </div>
        </div>

        <div className={`p-6 rounded-xl border ${theme === 'dark' ? 'bg-zinc-900/50 border-zinc-800' : 'bg-white border-zinc-200'}`}>
          <h3 className="font-semibold mb-4 flex items-center justify-between">
            <div className="flex items-center gap-2"><Trash2 size={18} className="text-red-500"/> Soft Deleted</div>
            <button onClick={emptyTrash} className="text-xs bg-red-500/20 text-red-500 px-3 py-1 rounded-full">Empty All</button>
          </h3>
          <div className="space-y-2 max-h-40 overflow-y-auto">
             {trash.length === 0 ? <p className="text-sm text-zinc-500">Trash is empty.</p> : trash.map(item => (
                <div key={item.id} className="flex justify-between items-center text-sm p-2 bg-zinc-800/30 rounded-lg">
                   <span className="truncate w-40">{item.data.title || item.data.name || 'Unknown item'}</span>
                   <button onClick={async ()=>{ await dbAPI.restoreFromTrash(item.id); loadData(); }} className="text-xs text-indigo-400 flex items-center gap-1"><RotateCcw size={12}/> Restore</button>
                </div>
             ))}
          </div>
        </div>
      </div>

      <div>
        <h3 className="font-semibold mb-4 flex items-center gap-2"><Activity size={18} /> Security Audit Log</h3>
        <div className={`rounded-xl border overflow-hidden ${theme === 'dark' ? 'border-zinc-800 bg-zinc-900/50' : 'border-zinc-200 bg-white'}`}>
          {logs.slice(0, 15).map((log, i) => (
            <div key={i} className={`p-3 flex justify-between items-center text-sm border-b last:border-0 ${theme === 'dark' ? 'border-zinc-800' : 'border-zinc-100'}`}>
              <div className="flex gap-4">
                <span className="font-mono text-zinc-500 w-32">{new Date(log.timestamp).toLocaleTimeString()}</span>
                <span className="font-semibold text-indigo-400 w-32">{log.action}</span>
                <span className="text-zinc-400">{log.details}</span>
              </div>
            </div>
          ))}
          {logs.length === 0 && <div className="p-4 text-center text-zinc-500 text-sm">No activity recorded yet.</div>}
        </div>
      </div>
    </div>
  );
}