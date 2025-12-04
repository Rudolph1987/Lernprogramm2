/* --- UNIVERSAL QUIZ PRO 2.0 - FINAL SCRIPT --- */

// --- 1. STATE MANAGEMENT ---
const AppState = {
    user: null,
    isAdmin: false, 
    db: {}, 
    questions: [],
    topicIntros: {},
    fileSettings: {
        limit: 0,
        time: 0
    },
    game: {
        score: 0,
        currentIdx: 0,
        selectedIndices: [],
        isPlaying: false,
        startTime: 0,
        timerInterval: null,
        finalTime: "00:00",
        totalErrors: 0,
        roundSet: [],
        wrongQuestions: [],
        consecutiveErrors: 0,
        timeLimitSec: 0
    },
    config: {
        salt: "QUIZ_SECURE_HASH_V2",
        encryptionKey: "TEACHER_SECURE_XOR_KEY_99",
        storageKeys: {
            users: 'univ_quiz_users_v3',
            settings: 'univ_quiz_settings',
            saves: 'univ_quiz_saves'
        }
    }
};

const AdminConfig = {
    masterPass: "Lehrer2024" // PASSWORT HIER ÄNDERN
};

// --- 2. SECURITY UTILS ---
const Security = {
    async hashPass(str) {
        const msgBuffer = new TextEncoder().encode(str);
        const hashBuffer = await crypto.subtle.digest('SHA-256', msgBuffer);
        const hashArray = Array.from(new Uint8Array(hashBuffer));
        return hashArray.map(b => b.toString(16).padStart(2, '0')).join('');
    },
    xorCipher(text) {
        let result = "";
        const key = AppState.config.encryptionKey;
        for(let i=0; i<text.length; i++) {
            result += String.fromCharCode(text.charCodeAt(i) ^ key.charCodeAt(i % key.length));
        }
        return result;
    },
    encryptData(obj) {
        try {
            return btoa(this.xorCipher(unescape(encodeURIComponent(JSON.stringify(obj)))));
        } catch(e) { console.error(e); return null; }
    },
    decryptData(b64) {
        try {
            return JSON.parse(decodeURIComponent(escape(this.xorCipher(atob(b64)))));
        } catch(e) { return null; }
    },
    generateHash(str) {
        let hash = 0;
        if (str.length === 0) return hash;
        for (let i = 0; i < str.length; i++) {
            hash = ((hash << 5) - hash) + str.charCodeAt(i);
            hash = hash & hash;
        }
        return hash;
    },
    escapeHTML(str) {
        if(!str) return "";
        const div = document.createElement('div');
        div.textContent = str;
        return div.innerHTML;
    }
};

// --- 3. UI HELPERS ---
const UI = {
    showToast(msg, type='info') {
        const container = document.getElementById('toastContainer');
        const el = document.createElement('div');
        el.className = `toast toast-${type}`;
        el.textContent = msg;
        container.appendChild(el);
        SoundFX.click(); 
        setTimeout(() => {
            el.classList.add('fade-out');
            setTimeout(() => el.remove(), 500);
        }, 3000);
    },
    switchScreen(screenId) {
        document.querySelectorAll('.screen').forEach(s => s.classList.add('hidden'));
        const target = document.getElementById(screenId);
        if(target) {
            target.classList.remove('hidden');
            target.style.display = 'flex'; 
            window.scrollTo(0,0);
        }
    }
};

// --- 4. AUDIO ENGINE ---
const SoundFX = {
    ctx: null, muted: false,
    init() { 
        if (!this.ctx) {
            const AudioCtor = window.AudioContext || window.webkitAudioContext;
            this.ctx = new AudioCtor();
        }
        if (this.ctx && this.ctx.state === 'suspended') this.ctx.resume();
    },
    toggleMute() { 
        this.muted = !this.muted; 
        document.getElementById('muteBtn').textContent = this.muted ? "🔇" : "🔊"; 
    },
    playTone(freq, type, dur, start=0) {
        if (this.muted || !this.ctx) return;
        try {
            const osc = this.ctx.createOscillator(); const gain = this.ctx.createGain();
            osc.type = type; osc.frequency.setValueAtTime(freq, this.ctx.currentTime + start);
            gain.gain.setValueAtTime(0.05, this.ctx.currentTime + start); 
            gain.gain.exponentialRampToValueAtTime(0.001, this.ctx.currentTime + start + dur);
            osc.connect(gain); gain.connect(this.ctx.destination); 
            osc.start(this.ctx.currentTime + start); osc.stop(this.ctx.currentTime + start + dur);
        } catch(e) {}
    },
    noise(dur) {
        if (this.muted || !this.ctx) return;
        try {
            const bufSz = this.ctx.sampleRate * dur;
            const buf = this.ctx.createBuffer(1, bufSz, this.ctx.sampleRate);
            const data = buf.getChannelData(0);
            for(let i=0; i<bufSz; i++) data[i] = Math.random() * 2 - 1;
            const src = this.ctx.createBufferSource(); src.buffer = buf;
            const gain = this.ctx.createGain(); gain.gain.value = 0.05;
            src.connect(gain); gain.connect(this.ctx.destination);
            src.start();
        } catch(e){}
    },
    click: () => SoundFX.playTone(600, 'triangle', 0.05),
    correct: () => { SoundFX.playTone(880, 'sine', 0.1); SoundFX.playTone(1760, 'square', 0.2, 0.1); },
    wrong: () => { SoundFX.playTone(150, 'sawtooth', 0.3); SoundFX.playTone(100, 'sawtooth', 0.4, 0.2); },
    victory: () => [523,659,783,1046].forEach((f,i)=>SoundFX.playTone(f,'square',0.1,i*0.1)),
    saved: () => { SoundFX.playTone(1200, 'sine', 0.1); SoundFX.playTone(2000, 'sine', 0.3, 0.1); },
    boot: () => { SoundFX.noise(1.5); SoundFX.playTone(1000, 'square', 0.2, 0.5); }
};

// --- 5. USER SYSTEM ---
const UserSystem = {
    loadDB() {
        try { 
            AppState.db = JSON.parse(localStorage.getItem(AppState.config.storageKeys.users)) || {}; 
        } catch(e) { AppState.db = {}; }
    },
    saveDB() {
        localStorage.setItem(AppState.config.storageKeys.users, JSON.stringify(AppState.db));
    },
    async register(user, pass) {
        user = user.trim();
        if(AppState.db[user]) return { ok: false, msg: "Name vergeben!" };
        if(user.length < 3 || pass.length < 3) return { ok: false, msg: "Zu kurz (min 3)." };
        
        const hash = await Security.hashPass(pass);
        AppState.db[user] = {
            pass: hash,
            created: new Date().toISOString(),
            history: [],
            stats: { totalScore: 0, gamesPlayed: 0 }
        };
        this.saveDB();
        return { ok: true, msg: "Registriert! Bitte anmelden." };
    },
    async login(user, pass) {
        user = user.trim();
        if(!AppState.db[user]) return { ok: false, msg: "Benutzer unbekannt." };
        
        const hash = await Security.hashPass(pass);
        if(AppState.db[user].pass !== hash) return { ok: false, msg: "Falsches Passwort." };
        
        AppState.user = { name: user, data: AppState.db[user] };
        return { ok: true };
    },
    saveProgress(score, grade, topic, errors) {
        if(!AppState.user) return;
        const entry = { date: new Date().toISOString(), topic, score, grade, errors };
        
        AppState.user.data.history.push(entry);
        AppState.user.data.stats.totalScore += score;
        AppState.user.data.stats.gamesPlayed++;
        
        AppState.db[AppState.user.name] = AppState.user.data;
        this.saveDB();
    }
};

// --- 6. APP INIT & EVENT LISTENERS ---
window.addEventListener('load', () => {
    UserSystem.loadDB();
    
    // Theme Check
    const savedTheme = localStorage.getItem('univ_quiz_theme');
    if(savedTheme) { 
        document.body.className = '';
        if(savedTheme === 'retro' || savedTheme==='fallout' || savedTheme==='fsk18' || savedTheme==='peugeot') {
             document.body.classList.add('scanlines');
        }
        document.body.classList.add(savedTheme + '-theme');
        if(savedTheme === 'clean') document.body.classList.add('clean-mode');
        document.getElementById('themeSelect').value = savedTheme;
    }

    setupEventListeners();
});

function setupEventListeners() {
    // Start Overlay
    document.getElementById('startTriggerBtn').addEventListener('click', () => {
        SoundFX.init();
        document.getElementById('clickToStartOverlay').style.display = 'none';
        
        const seen = sessionStorage.getItem('intro_seen');
        if(window.innerWidth < 800 || seen) {
            document.getElementById('cinematicIntro').style.display = 'none';
            UI.switchScreen('authScreen');
        } else {
            sessionStorage.setItem('intro_seen', 'true');
            runIntroSequence();
        }
    });

    document.getElementById('skipIntro').onclick = () => { 
        document.getElementById('cinematicIntro').style.display='none'; 
        UI.switchScreen('authScreen'); 
    };

    // Auth (Student)
    document.getElementById('btnLogin').onclick = async () => {
        const u = document.getElementById('loginUser').value;
        const p = document.getElementById('loginPass').value;
        const res = await UserSystem.login(u, p);
        if(res.ok) { 
            SoundFX.boot(); 
            AppState.isAdmin = false;
            updateAdminInterface();
            showStartScreen(); 
        }
        else UI.showToast(res.msg, 'error');
    };

    document.getElementById('btnRegister').onclick = async () => {
        const u = document.getElementById('loginUser').value;
        const p = document.getElementById('loginPass').value;
        const res = await UserSystem.register(u, p);
        UI.showToast(res.msg, res.ok ? 'success' : 'error');
    };
    
    document.getElementById('logoutBtn').onclick = () => {
        AppState.user = null;
        AppState.isAdmin = false;
        updateAdminInterface();
        document.getElementById('loginUser').value = "";
        document.getElementById('loginPass').value = "";
        UI.switchScreen('authScreen');
        UI.showToast("Abgemeldet", "info");
    };

    // Admin Auth Button
    const adminBtn = document.getElementById('adminLoginBtn');
    if(adminBtn) {
        adminBtn.onclick = () => {
            document.getElementById('adminModal').style.display = 'block';
            document.getElementById('adminLoginArea').classList.remove('hidden');
            document.getElementById('adminDashboard').classList.add('hidden');
            document.getElementById('adminPassInput').value = "";
            document.getElementById('adminPassInput').focus();
        };
        document.getElementById('closeAdminBtn').onclick = () => document.getElementById('adminModal').style.display = 'none';
        document.getElementById('adminAuthBtn').onclick = checkAdminAuth;
        document.getElementById('closeAdminDashboardBtn').onclick = () => document.getElementById('adminModal').style.display = 'none';
        
        // Enter key for admin pass
        document.getElementById('adminPassInput').onkeypress = (e) => { if(e.key === 'Enter') checkAdminAuth(); };
    }

    // File Loading & Template
    document.getElementById('gameFile').addEventListener('change', (e) => loadGameFile(e.target.files[0]));
    document.getElementById('templateBtn').onclick = downloadTemplate; 
    
    // Game Controls
    document.getElementById('startButton').onclick = initGame;
    document.getElementById('confirmButton').onclick = checkAnswer;
    document.getElementById('nextButton').onclick = nextQuestion;
    
    // Victory & Cert
    document.getElementById('restartButton').onclick = () => {
        SoundFX.click();
        UI.switchScreen('startScreen');
    };
    document.getElementById('certBtn').onclick = () => {
        SoundFX.click();
        showCertificate();
    };
    document.getElementById('downloadCertBtn').onclick = downloadCertificate;
    
    // Student Export
    document.getElementById('exportStudentBtn').onclick = exportStudentResult;

    // Navigation
    const nav = {
        'profileBtn': 'profileScreen',
        'teacherModeBtn': 'teacherScreen',
        'loadGameMenuBtn': 'loadGameScreen'
    };
    for(let btn in nav) {
        document.getElementById(btn).onclick = () => {
             if(btn === 'profileBtn') updateProfileUI();
             if(btn === 'loadGameMenuBtn') renderSaveList();
             UI.switchScreen(nav[btn]);
        };
    }
    
    // LINK ZUM EXTERNEN EDITOR
    document.getElementById('createModeBtn').onclick = () => {
        if(AppState.isAdmin) {
            window.open('Editor.html', '_blank');
        } else {
            UI.showToast("Zugriff verweigert.", "error");
        }
    };
    
    // Back Buttons
    document.querySelectorAll('button').forEach(b => {
        if(b.textContent.includes('Zurück')) {
            b.onclick = () => UI.switchScreen('startScreen');
        }
    });
    
    // Theme Switching
    document.getElementById('themeSelect').onchange = (e) => {
        const t = e.target.value;
        document.body.className = '';
        if(t==='retro' || t==='fallout' || t==='fsk18' || t==='peugeot') {
            document.body.classList.add('scanlines');
        }
        document.body.classList.add(t+'-theme');
        if(t==='clean') document.body.classList.add('clean-mode');
        localStorage.setItem('univ_quiz_theme', t);
    };

    // Modals
    document.getElementById('helpBtn').onclick = () => document.getElementById('helpModal').style.display='block';
    document.getElementById('closeHelpBtn').onclick = () => document.getElementById('helpModal').style.display='none';
    document.getElementById('closeCertBtn').onclick = () => document.getElementById('certificate').style.display='none';
    
    // Teacher Actions
    document.getElementById('clearTeacherDataBtn').onclick = () => {
        document.getElementById('teacherTableBody').innerHTML = "";
        const cvs = document.getElementById('gradeChart');
        cvs.getContext('2d').clearRect(0,0,cvs.width,cvs.height);
        UI.showToast("Liste geleert", "info");
    };
    
    document.getElementById('loadTeacherDataBtn').onclick = processTeacherFiles;
}

// --- 7. INTRO ANIMATION ---
function runIntroSequence() {
    const intro = document.getElementById('cinematicIntro');
    const student = document.getElementById('student');
    const led = document.getElementById('pcLed');
    const screen = document.getElementById('pcScreen');
    
    intro.style.display = 'flex';
    student.classList.add('walking');
    student.style.left = "calc(50% - 100px)";
    
    let steps = setInterval(() => SoundFX.noise(0.05), 300);
    
    setTimeout(() => { clearInterval(steps); student.classList.remove('walking'); student.classList.add('sitting'); SoundFX.noise(0.2); }, 2500);
    setTimeout(() => { SoundFX.playTone(500, 'square', 0.1); led.classList.add('on'); }, 3500);
    setTimeout(() => { SoundFX.boot(); screen.classList.add('active'); }, 4000);
    setTimeout(() => { intro.classList.add('zooming'); }, 5000);
    setTimeout(() => { 
        intro.style.display='none'; 
        UI.switchScreen('authScreen'); 
    }, 7000);
}

function showStartScreen() {
    UI.switchScreen('startScreen');
    document.querySelector('#startScreen h1').innerText = "HALLO " + AppState.user.name.toUpperCase();
}

// --- 8. FILE LOADING & SETTINGS ---
function loadGameFile(file) {
    if(!file) return;
    const reader = new FileReader();
    const isSecure = file.name.toLowerCase().endsWith('.uqz');
    
    reader.onload = (evt) => {
        try {
            let qs=[], intros={}, settings={limit:0, time:0};
            
            if(isSecure) {
                const data = Security.decryptData(evt.target.result);
                if(!data) throw new Error("Entschlüsselung fehlgeschlagen");
                qs = data.questions; 
                intros = data.intros || {};
                settings = data.settings || {limit:0, time:0};
            } else {
                if(typeof XLSX === 'undefined') { UI.showToast("Excel Modul fehlt! Internet?", "error"); return; }
                const wb = XLSX.read(new Uint8Array(evt.target.result), {type:'array'});
                const rows = XLSX.utils.sheet_to_json(wb.Sheets[wb.SheetNames[0]], {header:1});
                const p = parseExcelRows(rows);
                qs = p.qs; intros = p.intros; settings = p.settings;
            }
            
            AppState.questions = qs;
            AppState.topicIntros = intros;
            AppState.fileSettings = settings;
            
            updateTopicSelect();
            
            const limitInput = document.getElementById('questionLimit');
            const timeDisplay = document.getElementById('timeLimitDisplay');
            
            if(settings.limit > 0) {
                limitInput.value = settings.limit;
            } else {
                limitInput.value = "";
                limitInput.placeholder = "Alle";
            }
            
            if(settings.time > 0) {
                timeDisplay.textContent = settings.time + " Min";
                timeDisplay.style.color = "#ff5555";
            } else {
                timeDisplay.textContent = "∞";
                timeDisplay.style.color = "var(--accent-gold)";
            }
            
            document.getElementById('fileNameDisplay').textContent = "✅ " + file.name;
            document.getElementById('poolDisplay').innerHTML = `Pool: <b>${qs.length}</b> Aufgaben.<br><span style='font-size:8px'>Zeit: ${settings.time?settings.time+'m':'∞'} | Limit: ${settings.limit||'Alle'}</span>`;
            UI.showToast(`${qs.length} Aufgaben erfolgreich geladen!`, "success");
            
        } catch(err) {
            console.error(err);
            UI.showToast("Fehler beim Laden der Datei", "error");
        }
    };
    
    if(isSecure) reader.readAsText(file); else reader.readAsArrayBuffer(file);
}

function parseExcelRows(rows) {
    let qs = [], intros = {}, settings = {limit:0, time:0};
    for(let i=1; i<rows.length; i++) {
        const r = rows[i]; if(!r || !r[0]) continue;
        const cell0 = r[0].toString().trim();
        
        if(cell0 === "###INTRO###") {
            intros[r[11]?r[11].toString().trim():"Allgemein"] = r[1]?r[1].toString():"";
            continue;
        }
        
        if(cell0 === "###SETTINGS###") {
            settings.limit = parseInt(r[1]) || 0;
            settings.time = parseInt(r[2]) || 0;
            continue;
        }
        
        let choices = [];
        for(let k=1; k<=8; k++) if(r[k] && r[k].toString().trim() !== "") choices.push(r[k].toString().trim());
        if(choices.length < 2) continue;
        
        let correct = (r[9] ? r[9].toString() : "1").split(',').map(n=>parseInt(n)-1).filter(n=>!isNaN(n));
        qs.push({ 
            q: cell0, 
            choices, 
            correct, 
            explain: r[10]||"", 
            topic: r[11] ? r[11].toString().trim() : "Allgemein", 
            img: r[12]||null 
        });
    }
    return { qs, intros, settings };
}

function updateTopicSelect() {
    const sel = document.getElementById('topicSelect');
    sel.innerHTML = '<option value="ALL">ALLE THEMEN</option>';
    const topics = new Set(AppState.questions.map(q => q.topic));
    Array.from(topics).sort().forEach(t => {
        const opt = document.createElement('option');
        opt.value = t; opt.textContent = t;
        sel.appendChild(opt);
    });
    sel.disabled = false;
    document.getElementById('startButton').disabled = false;
}

// --- 9. GAME ENGINE ---
function initGame() {
    SoundFX.click();
    const t = document.getElementById('topicSelect').value;
    let pool = (t==='ALL') ? [...AppState.questions] : AppState.questions.filter(q=>q.topic===t);
    
    for(let i=pool.length-1; i>0; i--) { const j=Math.floor(Math.random()*(i+1)); [pool[i],pool[j]]=[pool[j],pool[i]]; }
    
    if(pool.length === 0) { UI.showToast("Keine Fragen für dieses Thema!", "error"); return; }
    
    let limit = parseInt(document.getElementById('questionLimit').value);
    if(!limit || limit <= 0) limit = pool.length;
    
    AppState.game.roundSet = pool.slice(0, limit);
    
    Object.assign(AppState.game, {
        score: 0, currentIdx: 0, totalErrors: 0, 
        wrongQuestions: [], isPlaying: true, consecutiveErrors: 0,
        timeLimitSec: (AppState.fileSettings.time || 0) * 60
    });
    
    document.getElementById('currentTopic').textContent = (t==='ALL') ? "GEMISCHT" : t;
    
    if(AppState.topicIntros[t]) {
        document.getElementById('introText').innerText = AppState.topicIntros[t];
        UI.switchScreen('introScreen');
        document.getElementById('startAfterIntroBtn').onclick = startGameLoop;
    } else {
        startGameLoop();
    }
}

function startGameLoop() {
    UI.switchScreen('quizArea');
    AppState.game.startTime = Date.now();
    if(AppState.game.timerInterval) clearInterval(AppState.game.timerInterval);
    
    AppState.game.timerInterval = setInterval(() => {
        const now = Date.now();
        const diff = Math.floor((now - AppState.game.startTime)/1000);
        
        if(AppState.game.timeLimitSec > 0) {
            const remaining = AppState.game.timeLimitSec - diff;
            
            if(remaining <= 0) {
                clearInterval(AppState.game.timerInterval);
                document.getElementById('timer').textContent = "ZEIT ABGELAUFEN!";
                document.getElementById('timer').style.color = "red";
                SoundFX.wrong();
                setTimeout(finishGame, 1000);
                return;
            }
            
            const m = Math.floor(remaining / 60).toString().padStart(2,'0');
            const s = (remaining % 60).toString().padStart(2,'0');
            document.getElementById('timer').textContent = `Restzeit: ${m}:${s}`;
            document.getElementById('timer').style.color = remaining < 60 ? "red" : "var(--accent-gold)";
            
        } else {
            AppState.game.finalTime = `${Math.floor(diff/60).toString().padStart(2,'0')}:${(diff%60).toString().padStart(2,'0')}`;
            document.getElementById('timer').textContent = `Zeit: ${AppState.game.finalTime}`;
            document.getElementById('timer').style.color = "var(--accent-gold)";
        }
        
    }, 1000);
    
    loadQuestion();
}

function loadQuestion() {
    const g = AppState.game;
    if(g.currentIdx >= g.roundSet.length) { finishGame(); return; }
    
    const curr = g.roundSet[g.currentIdx];
    g.selectedIndices = [];
    
    document.getElementById('question').textContent = curr.q;
    document.getElementById('multiHint').style.display = (curr.correct.length>1) ? 'block' : 'none';
    
    document.getElementById('feedback').textContent = '';
    document.getElementById('explanation').style.display = 'none';
    document.getElementById('confirmButton').style.display = 'inline-block';
    document.getElementById('nextButton').style.display = 'none';
    
    const imgCont = document.getElementById('imageContainer');
    if(curr.img) {
        imgCont.style.display = 'flex';
        imgCont.innerHTML = `<img id="questionImg" src="${curr.img}" onerror="this.style.display='none'">`;
    } else imgCont.style.display = 'none';
    
    const choicesDiv = document.getElementById('choices');
    choicesDiv.innerHTML = '';
    let displayC = curr.choices.map((txt, i) => ({txt, oid: i}));
    
    for(let i=displayC.length-1; i>0; i--) { const j=Math.floor(Math.random()*(i+1)); [displayC[i],displayC[j]]=[displayC[j],displayC[i]]; }
    
    displayC.forEach((item, idx) => {
        const div = document.createElement('button');
        div.className = 'choice';
        div.dataset.oid = item.oid;
        const safeTxt = Security.escapeHTML(item.txt.trim());
        const isImg = item.txt.match(/\.(jpeg|jpg|gif|png|webp|svg)$/i) || item.txt.startsWith('data:image');
        
        div.innerHTML = `<span class="key-hint">${idx+1}</span> <span style="flex-grow:1;">${isImg ? `<img src="${item.txt.trim()}" class="answer-img">` : safeTxt}</span>`;
        
        div.onclick = () => {
             if(div.classList.contains('disabled')) return;
             SoundFX.click();
             const oid = parseInt(div.dataset.oid);
             if(g.selectedIndices.includes(oid)) {
                 g.selectedIndices = g.selectedIndices.filter(id => id!==oid);
                 div.classList.remove('selected');
             } else {
                 g.selectedIndices.push(oid);
                 div.classList.add('selected');
             }
        };
        choicesDiv.appendChild(div);
    });
    
    updateHUD();
}

function checkAnswer() {
    const g = AppState.game;
    const curr = g.roundSet[g.currentIdx];
    const user = g.selectedIndices.sort((a,b)=>a-b);
    const correct = curr.correct.sort((a,b)=>a-b);
    
    const isCorrect = JSON.stringify(user) === JSON.stringify(correct);
    
    document.querySelectorAll('.choice').forEach(div => {
        div.classList.add('disabled');
        const oid = parseInt(div.dataset.oid);
        if(correct.includes(oid)) div.classList.add(user.includes(oid) ? 'correct-highlight' : 'missed-highlight');
        else if(user.includes(oid)) div.classList.add('wrong-highlight');
    });
    
    const fb = document.getElementById('feedback');
    if(isCorrect) {
        SoundFX.correct();
        fb.innerHTML = '<span style="color:#00FF00">Richtig!</span>';
        g.score += 100;
        g.consecutiveErrors = 0;
    } else {
        SoundFX.wrong();
        fb.innerHTML = '<span style="color:red">Falsch!</span>';
        g.score = Math.max(0, g.score - 20);
        g.totalErrors++;
        g.consecutiveErrors++;
        if(!g.wrongQuestions.includes(curr.q)) g.wrongQuestions.push(curr.q);
        
        if(g.consecutiveErrors >= 6) UI.showToast("Tipp: Nutze das Internet zur Recherche!", "info");
    }
    
    if(curr.explain) {
        document.getElementById('explanation').textContent = "ℹ️ " + curr.explain;
        document.getElementById('explanation').style.display = 'block';
    }
    
    document.getElementById('confirmButton').style.display = 'none';
    document.getElementById('nextButton').style.display = 'inline-block';
    document.getElementById('nextButton').focus();
    updateHUD();
}

function nextQuestion() {
    AppState.game.currentIdx++;
    loadQuestion();
}

function updateHUD() {
    const g = AppState.game;
    document.getElementById('score').textContent = `Punkte: ${g.score}`;
    document.getElementById('totalErrorsDisplay').textContent = `Fehler: ${g.totalErrors}`;
    document.getElementById('progress').textContent = `Frage: ${g.currentIdx+1}/${g.roundSet.length}`;
    document.getElementById('progressBarFill').style.width = ((g.currentIdx)/g.roundSet.length*100) + "%";
}

function finishGame() {
    clearInterval(AppState.game.timerInterval);
    SoundFX.victory();
    UI.switchScreen('victoryScreen');
    
    const max = AppState.game.roundSet.length * 100;
    const ratio = AppState.game.score / max;
    const grade = (!max) ? "-" : (ratio >= 0.92 ? "1" : ratio >= 0.81 ? "2" : ratio >= 0.67 ? "3" : ratio >= 0.50 ? "4" : ratio >= 0.30 ? "5" : "6");
    
    document.getElementById('victoryScore').textContent = `Endstand: ${AppState.game.score} / ${max}`;
    document.getElementById('victoryGrade').textContent = `Note: ${grade}`;
    document.getElementById('victoryTotalErrors').textContent = `Fehler: ${AppState.game.totalErrors}`;
    
    if(AppState.user && AppState.user.name !== "LEHRER") {
        UserSystem.saveProgress(AppState.game.score, grade, document.getElementById('currentTopic').textContent, AppState.game.totalErrors);
        document.getElementById('playerName').value = AppState.user.name;
    }
}

// --- 10. CERTIFICATE LOGIC ---
function showCertificate() {
    const name = document.getElementById('playerName').value || (AppState.user ? AppState.user.name : "Gast");
    document.getElementById('certName').textContent = "Spieler: " + name;
    document.getElementById('certScore').textContent = "Punkte: " + AppState.game.score;
    document.getElementById('certificate').style.display = 'block';
}

async function downloadCertificate() {
    if(!window.jspdf) return UI.showToast("PDF Modul lädt noch...", "error");
    const { jsPDF } = window.jspdf;
    const doc = new jsPDF({ orientation: 'landscape' });

    doc.setFillColor(20, 20, 20);
    doc.rect(0, 0, 297, 210, 'F');
    doc.setDrawColor(255, 215, 0);
    doc.setLineWidth(5);
    doc.rect(10, 10, 277, 190, 'S');

    doc.setTextColor(255, 215, 0);
    doc.setFontSize(40);
    doc.text("URKUNDE", 148, 50, { align: "center" });

    doc.setTextColor(255, 255, 255);
    doc.setFontSize(20);
    const name = document.getElementById('certName').textContent;
    const score = document.getElementById('certScore').textContent;

    doc.text(name, 148, 90, { align: "center" });
    doc.text(score, 148, 110, { align: "center" });
    doc.text("Datum: " + new Date().toLocaleDateString(), 148, 130, { align: "center" });
    
    doc.setFontSize(12);
    doc.setTextColor(150, 150, 150);
    doc.text("Universal Quiz Pro - Verified Result", 148, 180, { align: "center" });

    doc.save("Urkunde.pdf");
}

function downloadTemplate() {
    if(typeof XLSX === 'undefined') return UI.showToast("Excel Plugin noch nicht geladen", "error");
    
    const headers = ["Frage", "Antwort A", "Antwort B", "Antwort C", "Antwort D", "Antwort E", "Antwort F", "Antwort G", "Antwort H", "Richtige (1-8)", "Erklärung", "Thema", "Bild-URL"];
    const row1 = ["Welche Farbe hat eine Banane?", "Rot", "Gelb", "Blau", "Lila", "", "", "", "", "2", "Weil sie reif ist.", "Natur", ""];
    const row2 = ["###INTRO###", "Hier lernst du alles über die Natur.", "", "", "", "", "", "", "", "", "", "Natur", ""];

    const wb = XLSX.utils.book_new();
    const ws = XLSX.utils.aoa_to_sheet([headers, row1, row2]);
    ws['!cols'] = [{wch:40}, {wch:15}, {wch:15}, {wch:15}, {wch:15}, {wch:10}, {wch:10}, {wch:10}, {wch:10}, {wch:15}, {wch:30}, {wch:15}, {wch:20}];

    XLSX.utils.book_append_sheet(wb, ws, "Quiz-Vorlage");
    XLSX.writeFile(wb, "Quiz_Vorlage.xlsx");
}

function exportStudentResult() {
    const name = document.getElementById('playerName').value.trim();
    if(!name) return UI.showToast("Name fehlt!", "error");
    
    const g = AppState.game;
    const hashStr = name + g.score + g.totalErrors + g.finalTime + AppState.config.salt;
    const hash = Security.generateHash(hashStr);
    
    const data = {
        n: name, s: g.score, e: g.totalErrors, t: g.finalTime, 
        top: document.getElementById('currentTopic').textContent,
        wq: g.wrongQuestions, qCnt: g.roundSet.length,
        d: new Date().toISOString(), h: hash
    };
    
    downloadFile(btoa(unescape(encodeURIComponent(JSON.stringify(data)))), `Ergebnis_${name}.txt`, "text/plain");
    UI.showToast("Ergebnis gespeichert!", "success");
}

function downloadFile(content, name, type) {
    const a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob([content], {type}));
    a.download = name;
    a.click();
}

// --- 13. TEACHER DASHBOARD LOGIC ---
async function processTeacherFiles() {
    const fileInput = document.getElementById('studentFiles');
    const files = fileInput.files;
    
    if(files.length === 0) return UI.showToast("Keine Dateien gewählt", "error");
    
    const tbody = document.getElementById('teacherTableBody');
    let loadedCount = 0;
    let gradesDistribution = { "1":0, "2":0, "3":0, "4":0, "5":0, "6":0 };
    
    const manualMax = parseInt(document.getElementById('maxScoreInput').value) || 0;

    for (let file of files) {
        try {
            const text = await file.text();
            
            const jsonStr = decodeURIComponent(escape(atob(text)));
            const data = JSON.parse(jsonStr);
            
            let grade = "-";
            const maxScore = manualMax > 0 ? manualMax : (data.qCnt * 100);
            
            if(maxScore > 0) {
                const percent = data.s / maxScore;
                grade = (percent >= 0.92 ? "1" : percent >= 0.81 ? "2" : percent >= 0.67 ? "3" : percent >= 0.50 ? "4" : percent >= 0.30 ? "5" : "6");
            }
            
            if(gradesDistribution[grade] !== undefined) gradesDistribution[grade]++;
            
            const tr = document.createElement('tr');
            tr.innerHTML = `
                <td>${tbody.children.length + 1}</td>
                <td>${Security.escapeHTML(data.n)}</td>
                <td>${data.s} / ${maxScore}</td>
                <td style="font-weight:bold; color:${getGradeColor(grade)}">${grade}</td>
                <td>${data.e}</td>
                <td><span style="color:#0f0">OK</span></td>
            `;
            tbody.appendChild(tr);
            loadedCount++;
            
        } catch (err) {
            console.error(err);
            const tr = document.createElement('tr');
            tr.innerHTML = `<td colspan="6" style="color:red">Fehler: Datei "${file.name}" ist ungültig oder beschädigt.</td>`;
            tbody.appendChild(tr);
        }
    }
    
    UI.showToast(`${loadedCount} Datensätze geladen`, "success");
    fileInput.value = ""; 
    updateTeacherChart(gradesDistribution);
}

function getGradeColor(g) {
    if(g==="1") return "#00FF00";
    if(g==="2") return "#ADFF2F";
    if(g==="3") return "#FFFF00";
    if(g==="4") return "#FFA500";
    if(g==="5") return "#FF4500";
    return "#FF0000";
}

function updateTeacherChart(dist) {
    const canvas = document.getElementById('gradeChart');
    if(!canvas) return;
    const ctx = canvas.getContext('2d');
    const w = canvas.width;
    const h = canvas.height;
    
    ctx.clearRect(0, 0, w, h);
    ctx.fillStyle = "#111"; 
    ctx.fillRect(0,0,w,h);
    
    const grades = ["1", "2", "3", "4", "5", "6"];
    const maxVal = Math.max(...Object.values(dist), 1); 
    const barW = (w - 80) / 6;
    
    grades.forEach((g, i) => {
        const count = dist[g] || 0;
        const barH = (count / maxVal) * (h - 60);
        const x = 40 + i * barW + 10;
        const y = h - 30 - barH;
        
        ctx.fillStyle = getGradeColor(g);
        ctx.fillRect(x, y, barW - 20, barH);
        
        ctx.fillStyle = "#fff";
        ctx.font = "16px monospace";
        ctx.fillText(count, x + (barW-20)/2 - 5, y - 5);
        
        ctx.fillStyle = "#aaa";
        ctx.fillText("Note " + g, x + (barW-20)/2 - 20, h - 10);
    });
}

// --- 14. ADMIN FUNCTIONS (PW RESET, DELETE, INTERFACE) ---
function checkAdminAuth() {
    const input = document.getElementById('adminPassInput').value;
    
    if(input === AdminConfig.masterPass) {
        AppState.isAdmin = true;
        
        // Dummy Admin User
        AppState.user = { 
            name: "LEHRER", 
            data: { history: [], stats: { totalScore: 0, gamesPlayed: 0 } } 
        };
        
        updateAdminInterface(); 
        
        document.getElementById('adminModal').style.display = 'none';
        UI.switchScreen('startScreen');
        UI.showToast("Lehrer-Modus aktiviert!", "success");
        
        // Optional: Zeige User-Liste auch beim Start? 
        // document.getElementById('adminDashboard').classList.remove('hidden');
        
    } else {
        UI.showToast("Falsches Passwort!", "error");
    }
}

function updateAdminInterface() {
    const adminBtns = document.querySelectorAll('.admin-only');
    
    adminBtns.forEach(btn => {
        if(AppState.isAdmin) {
            btn.style.display = 'block'; 
            btn.classList.remove('hidden'); 
        } else {
            btn.style.display = ''; 
        }
    });
}

function renderUserManagementList() {
    const container = document.getElementById('userListContainer');
    container.innerHTML = "";
    
    const db = JSON.parse(localStorage.getItem(AppState.config.storageKeys.users)) || {};
    const users = Object.keys(db);
    
    if(users.length === 0) {
        container.innerHTML = "<p>Keine Benutzer gefunden.</p>";
        return;
    }
    
    const table = document.createElement('table');
    table.style.width = "100%";
    table.innerHTML = `<thead><tr><th>Name</th><th>Aktionen</th></tr></thead>`;
    const tbody = document.createElement('tbody');
    
    users.forEach(username => {
        const tr = document.createElement('tr');
        tr.innerHTML = `
            <td style="color:var(--accent-gold);">${Security.escapeHTML(username)}</td>
            <td class="flex gap-5">
                <button class="mini-btn blue" onclick="adminResetPass('${username}')">PW Reset (1234)</button>
                <button class="mini-btn red" onclick="adminDeleteUser('${username}')">Löschen</button>
            </td>
        `;
        tbody.appendChild(tr);
    });
    
    table.appendChild(tbody);
    container.appendChild(table);
}

window.adminResetPass = async (username) => {
    if(!confirm(`Passwort für "${username}" auf "1234" setzen?`)) return;
    
    const db = JSON.parse(localStorage.getItem(AppState.config.storageKeys.users));
    if(db[username]) {
        const newHash = await Security.hashPass("1234");
        db[username].pass = newHash;
        
        localStorage.setItem(AppState.config.storageKeys.users, JSON.stringify(db));
        AppState.db = db;
        UI.showToast(`Passwort für ${username} ist jetzt "1234"`, "success");
    }
};

window.adminDeleteUser = (username) => {
    if(!confirm(`Benutzer "${username}" und ALLE Daten wirklich löschen?`)) return;
    
    const db = JSON.parse(localStorage.getItem(AppState.config.storageKeys.users));
    if(db[username]) {
        delete db[username];
        localStorage.setItem(AppState.config.storageKeys.users, JSON.stringify(db));
        AppState.db = db;
        renderUserManagementList(); 
        UI.showToast(`Benutzer ${username} gelöscht`, "info");
    }
};