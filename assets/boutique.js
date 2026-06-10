document.addEventListener('DOMContentLoaded', () => {

    /* ==========================================
       0. CONFIGURATION DU BACKEND (FLUENT BOOKING & WP)
       ========================================== */
    const CONFIG = {
        // Activé pour appeler en direct l'API de demo.santeanime.com !
        useRealBackend: true, 
        
        // Nouvel URL de l'API publique personnalisée (évite les blocages WAF Tiger Protect et les restrictions CORS)
        wpApiBase: '/wp-json/mindflow/v1',
        
        // ID de l'événement de coaching créé (Coaching Individuel : Focus & Alignement)
        coachingEventId: 1 
    };

    /* ==========================================
       1. THEME SWITCHING (LIGHT / DARK)
       ========================================== */
    const themeToggleBtn = document.getElementById('theme-toggle');
    const htmlEl = document.documentElement;

    // Load saved theme or default to dark
    const savedTheme = localStorage.getItem('theme') || 'dark';
    htmlEl.setAttribute('data-theme', savedTheme);

    themeToggleBtn.addEventListener('click', () => {
        const currentTheme = htmlEl.getAttribute('data-theme');
        const newTheme = currentTheme === 'dark' ? 'light' : 'dark';
        htmlEl.setAttribute('data-theme', newTheme);
        localStorage.setItem('theme', newTheme);
    });

    /* ==========================================
       2. ACCORDION (EXPAND IN-PLACE CARDS)
       ========================================== */
    const productCards = document.querySelectorAll('.product-card');

    productCards.forEach(card => {
        const trigger = card.querySelector('.product-trigger');
        
        trigger.addEventListener('click', (e) => {
            const isActive = card.classList.contains('active');
            
            // Close all other cards
            productCards.forEach(otherCard => {
                if (otherCard !== card) {
                    otherCard.classList.remove('active');
                    otherCard.querySelector('.product-trigger').setAttribute('aria-expanded', 'false');
                }
            });

            // Toggle current card
            if (isActive) {
                card.classList.remove('active');
                trigger.setAttribute('aria-expanded', 'false');
            } else {
                card.classList.add('active');
                trigger.setAttribute('aria-expanded', 'true');
                
                // Track card open in Microsoft Clarity
                if (typeof window.clarity === 'function') {
                    window.clarity("event", "product_card_opened", { card_id: card.id });
                }
                
                // Smooth scroll to card
                setTimeout(() => {
                    card.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
                }, 300);
            }
        });

        // Prevent click events inside the card content from closing the accordion
        const content = card.querySelector('.product-content-wrapper');
        content.addEventListener('click', (e) => {
            e.stopPropagation();
        });
    });

    /* ==========================================
       3. DYNAMIC SCHEDULER (COACHING & WORDPRESS)
       ========================================== */
    const daysContainer = document.getElementById('coaching-days');
    const slotsContainer = document.getElementById('coaching-slots');
    
    let selectedDateStr = "";
    let selectedDateISO = ""; // Format YYYY-MM-DD pour l'API Fluent Booking
    let selectedSlotTime = "";
    let allAvailableSlots = {}; // Cache des créneaux chargés depuis l'API

    async function initCoachingScheduler() {
        if (!daysContainer || !slotsContainer) return;
        
        daysContainer.innerHTML = '<div style="grid-column: span 3; font-size: 0.85rem; color: var(--color-text-muted); text-align: center; padding: 10px;">Chargement des disponibilités...</div>';
        
        if (CONFIG.useRealBackend) {
            try {
                // Requête directe vers l'API publique de Fluent Booking personnalisée
                const response = await fetch(`${CONFIG.wpApiBase}/slots?timezone=Europe/Paris`);
                if (response.ok) {
                    const data = await response.json();
                    allAvailableSlots = data.available_slots || {};
                    renderDaysFromSlots();
                } else {
                    throw new Error("Impossible de joindre l'API WordPress");
                }
            } catch (error) {
                console.warn("Échec du chargement API, mode démonstration de secours :", error);
                useLocalFallbackScheduler();
            }
        } else {
            useLocalFallbackScheduler();
        }
    }

    // Affiche les jours disponibles à partir des clés reçues du serveur WP
    function renderDaysFromSlots() {
        const frenchDays = ['DIM', 'LUN', 'MAR', 'MER', 'JEU', 'VEN', 'SAM'];
        const dates = Object.keys(allAvailableSlots).sort(); // Liste triée de dates "YYYY-MM-DD"
        
        if (dates.length === 0) {
            daysContainer.innerHTML = '<div style="grid-column: span 3; font-size: 0.85rem; color: var(--color-error); text-align: center; padding: 10px;">Aucune séance disponible pour le moment.</div>';
            slotsContainer.innerHTML = '';
            return;
        }

        daysContainer.innerHTML = '';
        dates.forEach((dateISO, index) => {
            const parts = dateISO.split('-');
            const year = parseInt(parts[0], 10);
            const month = parseInt(parts[1], 10) - 1;
            const day = parseInt(parts[2], 10);
            const dateObj = new Date(year, month, day);
            
            const dayName = frenchDays[dateObj.getDay()];
            const dayNum = dateObj.getDate();

            const btn = document.createElement('div');
            btn.className = `day-btn ${index === 0 ? 'selected' : ''}`;
            if (index === 0) {
                selectedDateStr = formatDateLabel(dateObj);
                selectedDateISO = dateISO;
            }

            btn.innerHTML = `
                <span class="day-name">${dayName}</span>
                <span class="day-number">${dayNum}</span>
            `;

            btn.addEventListener('click', () => {
                document.querySelectorAll('.day-btn').forEach(b => b.classList.remove('selected'));
                btn.classList.add('selected');
                selectedDateStr = formatDateLabel(dateObj);
                selectedDateISO = dateISO;
                renderSlotsForSelectedDate();
            });

            daysContainer.appendChild(btn);
        });

        // Affiche les créneaux horaires de la première date disponible
        renderSlotsForSelectedDate();
    }

    // Affiche les heures libres du jour sélectionné
    function renderSlotsForSelectedDate() {
        slotsContainer.innerHTML = '';
        selectedSlotTime = ""; // Réinitialise l'heure sélectionnée
        
        const slots = allAvailableSlots[selectedDateISO] || [];
        
        if (slots.length === 0) {
            slotsContainer.innerHTML = '<div style="grid-column: span 3; font-size: 0.85rem; color: var(--color-text-muted); text-align: center; padding: 10px;">Aucun créneau libre pour ce jour.</div>';
            return;
        }

        slots.forEach(slot => {
            // slot.start est de format "2026-06-12 10:00:00" -> On extrait "10:00"
            const timePart = slot.start.split(' ')[1];
            const timeFormatted = timePart.substring(0, 5);
            
            const btn = document.createElement('div');
            btn.className = 'slot-btn';
            btn.textContent = timeFormatted;

            btn.addEventListener('click', () => {
                document.querySelectorAll('.slot-btn').forEach(b => b.classList.remove('selected'));
                btn.classList.add('selected');
                selectedSlotTime = timeFormatted;
            });

            slotsContainer.appendChild(btn);
        });
    }

    // Système de Secours Hors-ligne
    function useLocalFallbackScheduler() {
        generateDays();
        generateSlots();
    }

    // Génère les 6 prochains jours en local
    function generateDays() {
        const frenchDays = ['DIM', 'LUN', 'MAR', 'MER', 'JEU', 'VEN', 'SAM'];
        const daysList = [];
        let date = new Date();
        
        date.setDate(date.getDate() + 1);

        while (daysList.length < 6) {
            if (date.getDay() !== 0) {
                daysList.push({
                    dayName: frenchDays[date.getDay()],
                    dayNum: date.getDate(),
                    fullDate: new Date(date)
                });
            }
            date.setDate(date.getDate() + 1);
        }

        daysContainer.innerHTML = '';
        daysList.forEach((day, index) => {
            const btn = document.createElement('div');
            btn.className = `day-btn ${index === 0 ? 'selected' : ''}`;
            if (index === 0) {
                selectedDateStr = formatDateLabel(day.fullDate);
                selectedDateISO = day.fullDate.toISOString().split('T')[0];
            }

            btn.innerHTML = `
                <span class="day-name">${day.dayName}</span>
                <span class="day-number">${day.dayNum}</span>
            `;

            btn.addEventListener('click', () => {
                document.querySelectorAll('.day-btn').forEach(b => b.classList.remove('selected'));
                btn.classList.add('selected');
                selectedDateStr = formatDateLabel(day.fullDate);
                selectedDateISO = day.fullDate.toISOString().split('T')[0];
                generateSlots();
            });

            daysContainer.appendChild(btn);
        });
    }

    function formatDateLabel(date) {
        const months = ['janvier', 'février', 'mars', 'avril', 'mai', 'juin', 'juillet', 'août', 'septembre', 'octobre', 'novembre', 'décembre'];
        return `${date.getDate()} ${months[date.getMonth()]}`;
    }

    // Génère des créneaux aléatoires en local
    const baseSlots = ['09:00', '10:30', '11:30', '14:00', '15:30', '17:00'];
    
    function generateSlots() {
        slotsContainer.innerHTML = '';
        selectedSlotTime = "";
        
        let availableSlots = baseSlots.filter(() => Math.random() > 0.3).sort();
            
        if (availableSlots.length === 0) {
            availableSlots.push('14:00', '16:00');
        }

        availableSlots.forEach(time => {
            const btn = document.createElement('div');
            btn.className = 'slot-btn';
            btn.textContent = time;

            btn.addEventListener('click', () => {
                document.querySelectorAll('.slot-btn').forEach(b => b.classList.remove('selected'));
                btn.classList.add('selected');
                selectedSlotTime = time;
            });

            slotsContainer.appendChild(btn);
        });
    }

    // Initialisation
    initCoachingScheduler();

    /* ==========================================
       4. INPUT FORMATTERS
       ========================================== */
    const cardInputs = document.querySelectorAll('.card-number');
    const expiryInputs = document.querySelectorAll('input[placeholder="MM/AA"]');
    const cvcInputs = document.querySelectorAll('input[placeholder="•••"]');

    // Format credit card numbers: 4242 4242 4242 4242
    cardInputs.forEach(input => {
        input.addEventListener('input', (e) => {
            let value = e.target.value.replace(/\s+/g, '').replace(/[^0-9]/gi, '');
            let formattedValue = '';
            for (let i = 0; i < value.length; i++) {
                if (i > 0 && i % 4 === 0) {
                    formattedValue += ' ';
                }
                formattedValue += value[i];
            }
            e.target.value = formattedValue.slice(0, 19); // Max 19 characters (16 digits + 3 spaces)
        });
    });

    // Format card expiration: MM/AA
    expiryInputs.forEach(input => {
        input.addEventListener('input', (e) => {
            let value = e.target.value.replace(/[^0-9]/g, '');
            if (value.length > 2) {
                e.target.value = value.slice(0, 2) + '/' + value.slice(2, 4);
            } else {
                e.target.value = value;
            }
        });
    });

    // Limit CVC to numbers
    cvcInputs.forEach(input => {
        input.addEventListener('input', (e) => {
            e.target.value = e.target.value.replace(/[^0-9]/g, '').slice(0, 4);
        });
    });

    /* ==========================================
       5. FORM SUBMISSION & SUCCESS FLOWS
       ========================================== */
    const forms = {
        coaching: document.getElementById('form-coaching'),
        ebook: document.getElementById('form-ebook'),
        course: document.getElementById('form-course'),
        free: document.getElementById('form-free')
    };

    // Helper: Validate email
    function validateEmail(email) {
        const re = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
        return re.test(email);
    }

    // Helper: Trigger shake animation on input error
    function highlightError(input) {
        input.style.borderColor = 'var(--color-error)';
        input.style.boxShadow = '0 0 0 3px rgba(239, 68, 68, 0.2)';
        input.addEventListener('input', function clearError() {
            input.style.borderColor = '';
            input.style.boxShadow = '';
            input.removeEventListener('input', clearError);
        });
    }

    // Render Success Screen inside product card inner container
    function renderSuccess(cardId, productTitle, detailsObj, downloadAction = null) {
        const card = document.getElementById(cardId);
        const inner = card.querySelector('.product-inner');
        
        // Build details HTML rows
        let detailsHtml = '';
        for (const [label, val] of Object.entries(detailsObj)) {
            detailsHtml += `
                <div class="success-detail-row">
                    <span class="success-detail-label">${label}</span>
                    <span class="success-detail-val">${val}</span>
                </div>
            `;
        }

        // Build Success HTML
        const successHtml = `
            <div class="success-screen">
                <div class="success-icon-container">
                    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round">
                        <polyline points="20 6 9 17 4 12"></polyline>
                    </svg>
                </div>
                <h3 class="success-title">Merci pour votre commande !</h3>
                <p class="success-message">Votre achat pour <strong>${productTitle}</strong> a été validé avec succès. Un e-mail de confirmation vous a été envoyé.</p>
                
                <div class="success-details-card">
                    ${detailsHtml}
                </div>
                
                ${downloadAction ? `
                    <button class="btn-success-action" id="btn-success-download">
                        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" style="width:18px; height:18px;"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"></path><polyline points="7 10 12 15 17 10"></polyline><line x1="12" y1="15" x2="12" y2="3"></line></svg>
                        <span>${downloadAction.label}</span>
                    </button>
                ` : `
                    <button class="btn-success-action" id="btn-success-close">Fermer</button>
                `}
            </div>
        `;

        // Fade out original content, then swap and fade in success
        inner.style.transition = 'opacity 0.2s ease';
        inner.style.opacity = '0';
        
        setTimeout(() => {
            inner.innerHTML = successHtml;
            inner.style.opacity = '1';
            
            // Re-adjust card height inside grid wrapper
            card.scrollIntoView({ behavior: 'smooth', block: 'nearest' });

            // Hook up buttons
            if (downloadAction) {
                const downloadBtn = document.getElementById('btn-success-download');
                downloadBtn.addEventListener('click', () => {
                    downloadBtn.disabled = true;
                    downloadBtn.querySelector('span').textContent = 'Téléchargement lancé...';
                    
                    // Trigger fake download
                    const element = document.createElement('a');
                    const fileText = `Merci pour votre achat de ${productTitle}!\n\nID Commande: ${detailsObj["Numéro de Commande"] || "#MF-9999"}\nDate: ${new Date().toLocaleDateString()}\n\nCeci est un fichier de démonstration représentant votre produit digital.`;
                    element.setAttribute('href', 'data:text/plain;charset=utf-8,' + encodeURIComponent(fileText));
                    element.setAttribute('download', `${downloadAction.filename}`);
                    element.style.display = 'none';
                    document.body.appendChild(element);
                    element.click();
                    document.body.removeChild(element);

                    setTimeout(() => {
                        downloadBtn.disabled = false;
                        downloadBtn.querySelector('span').textContent = downloadAction.label;
                    }, 2000);
                });
            } else {
                document.getElementById('btn-success-close').addEventListener('click', () => {
                    card.classList.remove('active');
                });
            }
        }, 200);
    }

    // Submit Handler: COACHING
    if (forms.coaching) {
        forms.coaching.addEventListener('submit', async (e) => {
            e.preventDefault();
            
            const form = forms.coaching;
            const btn = document.getElementById('btn-pay-coaching');
            const nameInput = document.getElementById('coaching-name');
            const emailInput = document.getElementById('coaching-email');
            const cardInput = document.getElementById('coaching-card-number');
            const expiryInput = document.getElementById('coaching-card-expiry');
            const cvcInput = document.getElementById('coaching-card-cvc');

            let isValid = true;

            // 1. Verify Date/Time Selection
            if (!selectedDateStr || !selectedSlotTime) {
                isValid = false;
                alert("Veuillez sélectionner une date et un créneau horaire de coaching.");
                return;
            }

            // 2. Validate Text Fields
            if (nameInput.value.trim().length < 2) {
                isValid = false;
                highlightError(nameInput);
            }
            if (!validateEmail(emailInput.value)) {
                isValid = false;
                highlightError(emailInput);
            }
            if (cardInput.value.replace(/\s/g, '').length < 16) {
                isValid = false;
                highlightError(cardInput);
            }
            if (expiryInput.value.length < 5) {
                isValid = false;
                highlightError(expiryInput);
            }
            if (cvcInput.value.length < 3) {
                isValid = false;
                highlightError(cvcInput);
            }

            if (!isValid) return;

            // 3. Loading animation
            btn.classList.add('loading');
            btn.disabled = true;

            if (CONFIG.useRealBackend) {
                // APPEL RÉEL À L'API FLUENT BOOKING WORDPRESS (avec paiement simulé en front)
                try {
                    const response = await fetch(`${CONFIG.wpApiBase}/booking`, {
                        method: 'POST',
                        headers: {
                            'Content-Type': 'application/json'
                        },
                        body: JSON.stringify({
                            name: nameInput.value.trim(),
                            email: emailInput.value.trim(),
                            timezone: 'Europe/Paris',
                            event_time: `${selectedDateISO} ${selectedSlotTime}:00`,
                            source_url: window.location.href
                        })
                    });

                    const data = await response.json();
                    
                    if (response.ok && data.success) {
                        // Track coaching booking in Microsoft Clarity
                        if (typeof window.clarity === 'function') {
                            window.clarity("event", "coaching_booking_success");
                        }
                        btn.classList.remove('loading');
                        const url = `/thank-you/?type=coaching&cust_name=${encodeURIComponent(nameInput.value.trim())}&email=${encodeURIComponent(emailInput.value.trim())}&product=${encodeURIComponent('Coaching Focus & Alignement (60 min)')}&datetime=${encodeURIComponent(selectedDateStr + ' à ' + selectedSlotTime)}&orderid=${data.booking.hash}`;
                        window.location.href = url;
                    } else {
                        throw new Error(data.message || "La création du créneau a échoué");
                    }
                } catch (error) {
                    btn.classList.remove('loading');
                    btn.disabled = false;
                    alert("Erreur de réservation : " + error.message);
                }
            } else {
                // MODE DÉMO HORS-LIGNE
                setTimeout(() => {
                    btn.classList.remove('loading');
                    const orderId = 'MF-' + Math.floor(100000 + Math.random() * 900000);
                    const url = `/thank-you/?type=coaching&cust_name=${encodeURIComponent(nameInput.value.trim())}&email=${encodeURIComponent(emailInput.value.trim())}&product=${encodeURIComponent('Coaching Focus & Alignement (60 min)')}&datetime=${encodeURIComponent(selectedDateStr + ' à ' + selectedSlotTime)}&orderid=${orderId}`;
                    window.location.href = url;
                }, 2000);
            }
        });
    }

    // Submit Handler: EBOOK
    if (forms.ebook) {
        forms.ebook.addEventListener('submit', async (e) => {
            e.preventDefault();
            
            const form = forms.ebook;
            const btn = document.getElementById('btn-pay-ebook');
            const nameInput = document.getElementById('ebook-name');
            const emailInput = document.getElementById('ebook-email');
            const cardInput = document.getElementById('ebook-card-number');
            const expiryInput = document.getElementById('ebook-card-expiry');
            const cvcInput = document.getElementById('ebook-card-cvc');

            let isValid = true;

            if (nameInput.value.trim().length < 2) {
                isValid = false;
                highlightError(nameInput);
            }
            if (!validateEmail(emailInput.value)) {
                isValid = false;
                highlightError(emailInput);
            }
            if (cardInput.value.replace(/\s/g, '').length < 16) {
                isValid = false;
                highlightError(cardInput);
            }
            if (expiryInput.value.length < 5) {
                isValid = false;
                highlightError(expiryInput);
            }
            if (cvcInput.value.length < 3) {
                isValid = false;
                highlightError(cvcInput);
            }

            if (!isValid) return;

            btn.classList.add('loading');
            btn.disabled = true;

            try {
                const response = await fetch(`${CONFIG.wpApiBase}/purchase`, {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({
                        name: nameInput.value.trim(),
                        email: emailInput.value.trim(),
                        product: 'ebook'
                    })
                });
                const data = await response.json();
                if (response.ok && data.success) {
                    // Track ebook purchase in Microsoft Clarity
                    if (typeof window.clarity === 'function') {
                        window.clarity("event", "ebook_purchase_success");
                    }
                    btn.classList.remove('loading');
                    const orderId = 'MF-' + Math.floor(100000 + Math.random() * 900000);
                    window.location.href = `/thank-you/?type=ebook&cust_name=${encodeURIComponent(nameInput.value.trim())}&email=${encodeURIComponent(emailInput.value.trim())}&product=${encodeURIComponent('Le Guide du Focus Absolu')}&orderid=${orderId}`;
                } else {
                    throw new Error(data.message || "L'achat a échoué");
                }
            } catch (error) {
                btn.classList.remove('loading');
                btn.disabled = false;
                alert("Erreur d'achat : " + error.message);
            }
        });
    }

    // Submit Handler: COURSE
    if (forms.course) {
        forms.course.addEventListener('submit', async (e) => {
            e.preventDefault();
            
            const form = forms.course;
            const btn = document.getElementById('btn-pay-course');
            const nameInput = document.getElementById('course-name');
            const emailInput = document.getElementById('course-email');
            const cardInput = document.getElementById('course-card-number');
            const expiryInput = document.getElementById('course-card-expiry');
            const cvcInput = document.getElementById('course-card-cvc');

            let isValid = true;

            if (nameInput.value.trim().length < 2) {
                isValid = false;
                highlightError(nameInput);
            }
            if (!validateEmail(emailInput.value)) {
                isValid = false;
                highlightError(emailInput);
            }
            if (cardInput.value.replace(/\s/g, '').length < 16) {
                isValid = false;
                highlightError(cardInput);
            }
            if (expiryInput.value.length < 5) {
                isValid = false;
                highlightError(expiryInput);
            }
            if (cvcInput.value.length < 3) {
                isValid = false;
                highlightError(cvcInput);
            }

            if (!isValid) return;

            btn.classList.add('loading');
            btn.disabled = true;

            try {
                const response = await fetch(`${CONFIG.wpApiBase}/purchase`, {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({
                        name: nameInput.value.trim(),
                        email: emailInput.value.trim(),
                        product: 'course'
                    })
                });
                const data = await response.json();
                if (response.ok && data.success) {
                    // Track course purchase in Microsoft Clarity
                    if (typeof window.clarity === 'function') {
                        window.clarity("event", "course_purchase_success");
                    }
                    btn.classList.remove('loading');
                    const orderId = 'MF-' + Math.floor(100000 + Math.random() * 900000);
                    window.location.href = `/thank-you/?type=course&cust_name=${encodeURIComponent(nameInput.value.trim())}&email=${encodeURIComponent(emailInput.value.trim())}&product=${encodeURIComponent("L'Accélérateur de Focus")}&orderid=${orderId}`;
                } else {
                    throw new Error(data.message || "L'achat a échoué");
                }
            } catch (error) {
                btn.classList.remove('loading');
                btn.disabled = false;
                alert("Erreur d'achat : " + error.message);
            }
        });
    }

    // Submit Handler: FREE GIFT (Opt-in Lead Magnet)
    if (forms.free) {
        forms.free.addEventListener('submit', async (e) => {
            e.preventDefault();
            
            const form = forms.free;
            const btn = document.getElementById('btn-submit-free');
            const nameInput = document.getElementById('free-name');
            const emailInput = document.getElementById('free-email');

            let isValid = true;

            if (nameInput.value.trim().length < 2) {
                isValid = false;
                highlightError(nameInput);
            }
            if (!validateEmail(emailInput.value)) {
                isValid = false;
                highlightError(emailInput);
            }

            if (!isValid) return;

            btn.classList.add('loading');
            btn.disabled = true;

            try {
                const response = await fetch(`${CONFIG.wpApiBase}/optin`, {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({
                        name: nameInput.value.trim(),
                        email: emailInput.value.trim()
                    })
                });
                const data = await response.json();
                if (response.ok && data.success) {
                    // Track free opt-in in Microsoft Clarity
                    if (typeof window.clarity === 'function') {
                        window.clarity("event", "free_optin_success");
                    }
                    btn.classList.remove('loading');
                    const orderId = 'MF-' + Math.floor(100000 + Math.random() * 900000);
                    window.location.href = `/thank-you/?type=free&cust_name=${encodeURIComponent(nameInput.value.trim())}&email=${encodeURIComponent(emailInput.value.trim())}&product=${encodeURIComponent('Ma Boîte à Outils Productivity')}&orderid=${orderId}`;
                } else {
                    throw new Error(data.message || "L'inscription a échoué");
                }
            } catch (error) {
                btn.classList.remove('loading');
                btn.disabled = false;
                alert("Erreur d'inscription : " + error.message);
            }
        });
    }

});
