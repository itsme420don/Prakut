// Prakut Public Website Integration (Supabase Edge Functions: public-enquiry & public-content)
// Preserves static fallback content and existing visual design. Never holds secret keys.

const PRAKUT_DEFAULT_CONFIG = {
  supabaseUrl: '', // Configured at deploy time via window.PRAKUT_CONFIG or meta tags
  publishableKey: '',
  recaptchaSiteKey: '',
  enquiryEndpoint: '/functions/v1/public-enquiry',
  contentEndpoint: '/functions/v1/public-content',
};

function getPrakutConfig() {
  const winCfg = (typeof window !== 'undefined' && window.PRAKUT_CONFIG) ? window.PRAKUT_CONFIG : {};
  const metaUrl = document.querySelector('meta[name="prakut-supabase-url"]')?.getAttribute('content') || '';
  const metaKey = document.querySelector('meta[name="prakut-supabase-key"]')?.getAttribute('content') || '';
  const supabaseUrl = String(winCfg.supabaseUrl || metaUrl || PRAKUT_DEFAULT_CONFIG.supabaseUrl).replace(/\/+$/, '');
  const publishableKey = String(winCfg.publishableKey || metaKey || PRAKUT_DEFAULT_CONFIG.publishableKey).trim();
  const recaptchaSiteKey = String(winCfg.recaptchaSiteKey || PRAKUT_DEFAULT_CONFIG.recaptchaSiteKey).trim();
  return {
    supabaseUrl,
    publishableKey,
    recaptchaSiteKey,
    enquiryUrl: supabaseUrl ? `${supabaseUrl}${PRAKUT_DEFAULT_CONFIG.enquiryEndpoint}` : '',
    contentUrl: supabaseUrl ? `${supabaseUrl}${PRAKUT_DEFAULT_CONFIG.contentEndpoint}` : '',
  };
}

const PRAKUT_FORMS = {
  contactForm: { action: 'contact', formType: 'CONTACT_FORM' },
  auditForm: { action: 'audit', formType: 'FARM_HEALTH_AUDIT' },
  homeAuditForm: { action: 'homeAudit', formType: 'HOME_ASSESSMENT' },
  prakutOneForm: { action: 'prakutOne', formType: 'PRAKUT_ONE_INTEREST' },
  footerNewsletterForm: { action: 'newsletter', formType: 'NEWSLETTER_SIGNUP' },
};

const ALLOWLISTED_UTM_KEYS = ['utm_source', 'utm_medium', 'utm_campaign', 'utm_term', 'utm_content'];

function generateUuid() {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, function (c) {
    const r = (Math.random() * 16) | 0;
    const v = c === 'x' ? r : (r & 0x3) | 0x8;
    return v.toString(16);
  });
}

function getAllowlistedCampaign() {
  const params = new URLSearchParams(window.location.search);
  const campaign = {};
  ALLOWLISTED_UTM_KEYS.forEach(function (k) {
    const val = params.get(k);
    if (val && val.trim()) campaign[k] = val.trim().slice(0, 120);
  });
  return Object.keys(campaign).length > 0 ? campaign : null;
}

function getSourcePagePath() {
  const file = window.location.pathname.split('/').pop();
  return file ? '/' + file : '/index.html';
}

function setupMobileNavigation() {
  const toggle = document.getElementById('navToggle');
  const links = document.getElementById('navLinks');
  if (!toggle || !links) return;
  toggle.addEventListener('click', function () {
    const open = links.classList.toggle('is-open');
    toggle.setAttribute('aria-expanded', open ? 'true' : 'false');
  });
  links.querySelectorAll('a').forEach(function (link) {
    link.addEventListener('click', function () {
      links.classList.remove('is-open');
      toggle.setAttribute('aria-expanded', 'false');
    });
  });
}

function setupScrollReveal() {
  if ('IntersectionObserver' in window) {
    const observer = new IntersectionObserver(function (entries) {
      entries.forEach(function (entry) {
        if (entry.isIntersecting) {
          entry.target.classList.add('is-visible');
          observer.unobserve(entry.target);
        }
      });
    }, { threshold: 0.15 });
    document.querySelectorAll('.reveal').forEach(function (element) {
      observer.observe(element);
    });
  } else {
    document.querySelectorAll('.reveal').forEach(function (element) {
      element.classList.add('is-visible');
    });
  }
}

function setupTransformationPanel() {
  const panel = document.querySelector('[data-transformation-panel]');
  if (!panel) return;
  const description = panel.querySelector('.chain__description');
  const buttons = panel.querySelectorAll('.chain__button');
  buttons.forEach(function (button) {
    if (button.getAttribute('aria-selected') === 'true') {
      button.closest('.chain__item').classList.add('is-active');
    }
  });
  buttons.forEach(function (button) {
    button.addEventListener('click', function () {
      buttons.forEach(function (item) {
        item.closest('.chain__item').classList.remove('is-active');
        item.setAttribute('aria-selected', 'false');
      });
      button.closest('.chain__item').classList.add('is-active');
      button.setAttribute('aria-selected', 'true');
      description.textContent = button.dataset.description;
    });
  });
}

function setupTransformationTimeline() {
  const stages = document.querySelectorAll('.timeline__stage');
  const image = document.querySelector('[data-timeline-image]');
  const description = document.querySelector('[data-timeline-description]');
  const heading = document.querySelector('.timeline-detail .eyebrow');
  if (!stages.length || !image || !description || !heading) return;
  const details = {
    land: ['01 / Land', 'Assess land quality, utilisation, irrigation and long-term farm potential.', 'assets/stage-land.jpg'],
    operations: ['02 / Operations', 'Improve farm workflows, resource utilisation and day-to-day efficiency.', 'assets/stage-operations.jpg'],
    people: ['03 / People', 'Improve workforce management, roles, responsibilities and accountability.', 'assets/stage-people.jpg'],
    data: ['04 / Data', 'Use farm data to make better operational and financial decisions.', 'assets/stage-data.jpg'],
    crops: ['05 / Crops', 'Improve crop planning, productivity and farm output.', 'assets/stage-crops.jpg'],
    revenue: ['06 / Revenue', 'Identify opportunities to improve revenue and long-term profitability.', 'assets/stage-revenue.jpg'],
  };
  stages.forEach(function (stage) {
    stage.addEventListener('click', function () {
      const detail = details[stage.dataset.stage];
      if (!detail) return;
      stages.forEach(function (item) {
        item.classList.remove('is-active');
        item.setAttribute('aria-selected', 'false');
      });
      stage.classList.add('is-active');
      stage.setAttribute('aria-selected', 'true');
      heading.textContent = detail[0];
      description.textContent = detail[1];
      image.src = detail[2];
      image.alt = detail[0].split(' / ')[1] + ' transformation';
    });
  });
}

function setupCounters() {
  const counters = document.querySelectorAll('[data-counter]');
  if (!counters.length) return;
  const animateCounter = function (counter) {
    const target = Number(counter.dataset.counter);
    const duration = 1100;
    const start = performance.now();
    const update = function (time) {
      const progress = Math.min((time - start) / duration, 1);
      counter.textContent = String(Math.floor(progress * target));
      if (progress < 1) window.requestAnimationFrame(update);
    };
    window.requestAnimationFrame(update);
  };
  if (!('IntersectionObserver' in window)) {
    counters.forEach(function (counter) { counter.textContent = counter.dataset.counter; });
    return;
  }
  const observer = new IntersectionObserver(function (entries) {
    entries.forEach(function (entry) {
      if (entry.isIntersecting) {
        animateCounter(entry.target);
        observer.unobserve(entry.target);
      }
    });
  }, { threshold: 0.6 });
  counters.forEach(function (counter) { observer.observe(counter); });
}

function setupActiveNavigation() {
  const currentPage = location.pathname.split('/').pop() || 'index.html';
  document.querySelectorAll('.nav__links a').forEach(function (link) {
    if (link.getAttribute('href') === currentPage) {
      link.classList.add('is-active');
    }
  });
}

function isSafeHref(url) {
  if (typeof url !== 'string' || !url.trim()) return false;
  const u = url.trim();
  if (/^(javascript|data|vbscript):/i.test(u)) return false;
  if (/^[a-z0-9\-]+\.html(#.*)?$/i.test(u)) return true;
  if (u.startsWith('/') && !u.startsWith('//')) return true;
  try {
    const parsed = new URL(u);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch (e) {
    return false;
  }
}

// ---------- Published CMS Content Hydration (Safe Static Fallback) ----------
function getPageSlugFromPath() {
  const page = (location.pathname.split('/').pop() || 'index.html').toLowerCase();
  if (page === '' || page === 'index.html' || page === 'index-2.html') return 'homepage';
  return page.replace(/\.html$/, '');
}

function applyPublishedCmsContent(bundle) {
  if (!bundle || !bundle.page) return;
  const page = bundle.page;

  // Check active redirects without loops
  if (Array.isArray(bundle.redirects)) {
    const curPath = getSourcePagePath();
    const match = bundle.redirects.find(function (r) {
      return r.from_path === curPath && r.to_path && r.to_path !== curPath && r.to_path.startsWith('/') && !r.to_path.startsWith('//');
    });
    if (match) {
      window.location.replace(match.to_path);
      return;
    }
  }

  // Update SEO metadata only from published snapshot
  if (page.seo_title) document.title = page.seo_title;
  if (page.meta_description) {
    const metaDesc = document.querySelector('meta[name="description"]');
    if (metaDesc) metaDesc.setAttribute('content', page.meta_description);
  }
  if (page.og_title) {
    const ogTitle = document.querySelector('meta[property="og:title"]');
    if (ogTitle) ogTitle.setAttribute('content', page.og_title);
  }
  if (page.og_description) {
    const ogDesc = document.querySelector('meta[property="og:description"]');
    if (ogDesc) ogDesc.setAttribute('content', page.og_description);
  }

  const sections = Array.isArray(page.sections) ? page.sections : [];
  sections.forEach(function (sec) {
    const c = sec.content_json || {};
    if (sec.section_key === 'hero') {
      const hero = document.querySelector('.hero__copy');
      if (!hero) return;
      if (c.eyebrow && hero.querySelector('.eyebrow')) hero.querySelector('.eyebrow').textContent = c.eyebrow;
      if (c.heading && hero.querySelector('h1')) hero.querySelector('h1').textContent = c.heading;
      if (c.subheading && hero.querySelector('.hero__sub')) hero.querySelector('.hero__sub').textContent = c.subheading;
      if (c.tagline && hero.querySelector('.hero__tagline')) hero.querySelector('.hero__tagline').textContent = c.tagline;
      const btns = hero.querySelectorAll('.cta-row a');
      if (btns[0] && c.primary_cta_label) {
        btns[0].textContent = c.primary_cta_label;
        if (isSafeHref(c.primary_cta_url)) btns[0].setAttribute('href', c.primary_cta_url);
      }
      if (btns[1] && c.secondary_cta_label) {
        btns[1].textContent = c.secondary_cta_label;
        if (isSafeHref(c.secondary_cta_url)) btns[1].setAttribute('href', c.secondary_cta_url);
      }
    }

    if (sec.section_key === 'footer_contact') {
      const footerBottom = document.querySelectorAll('.footer__bottom span');
      if (footerBottom[0] && c.copyright) footerBottom[0].textContent = c.copyright;
      if (footerBottom[1] && c.tagline) footerBottom[1].textContent = c.tagline;
      const newsletterInput = document.querySelector('#footerNewsletterForm input[name="email"]');
      const newsletterBtn = document.querySelector('#footerNewsletterForm button[type="submit"]');
      if (newsletterInput && c.newsletter_placeholder) newsletterInput.setAttribute('placeholder', c.newsletter_placeholder);
      if (newsletterBtn && c.newsletter_button_label) newsletterBtn.textContent = c.newsletter_button_label;
    }
  });

  // Update published FAQs on homepage without innerHTML injection
  if (Array.isArray(bundle.faqs) && bundle.faqs.length > 0) {
    const faqContainer = document.querySelector('#faq .faq');
    if (faqContainer) {
      faqContainer.textContent = '';
      bundle.faqs.forEach(function (faq, idx) {
        const details = document.createElement('details');
        details.className = 'faq-item';
        if (idx === 0) details.setAttribute('open', '');
        const summary = document.createElement('summary');
        summary.appendChild(document.createTextNode(faq.question));
        const plus = document.createElement('span');
        plus.className = 'plus';
        plus.textContent = '+';
        summary.appendChild(plus);
        const ansWrap = document.createElement('div');
        ansWrap.className = 'faq-a';
        const p = document.createElement('p');
        p.textContent = faq.answer;
        ansWrap.appendChild(p);
        details.appendChild(summary);
        details.appendChild(ansWrap);
        faqContainer.appendChild(details);
      });
    }
  }
}

async function hydratePublishedCmsContent() {
  const cfg = getPrakutConfig();
  if (!cfg.contentUrl || !cfg.publishableKey) return; // Static fallback remains active

  const slug = getPageSlugFromPath();
  const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
  const timeout = controller ? setTimeout(function () { controller.abort(); }, 4000) : null;

  try {
    const res = await fetch(`${cfg.contentUrl}?type=bundle&slug=${encodeURIComponent(slug)}`, {
      method: 'GET',
      headers: {
        'apikey': cfg.publishableKey,
        'Authorization': `Bearer ${cfg.publishableKey}`,
      },
      signal: controller ? controller.signal : undefined,
    });
    if (!res.ok) return; // Keep static fallback silently on 404/5xx
    const json = await res.json();
    if (json && json.data) {
      applyPublishedCmsContent(json.data);
    }
  } catch (e) {
    // Silent fallback to static HTML/assets — never display raw CMS API errors to visitors
  } finally {
    if (timeout) clearTimeout(timeout);
  }
}

// ---------- Public Form Submission via Edge Function public-enquiry ----------
async function getRecaptchaTokenIfLoaded(action, siteKey) {
  if (!siteKey || typeof grecaptcha === 'undefined' || !grecaptcha.enterprise) {
    return null;
  }
  await new Promise(function (resolve) {
    grecaptcha.enterprise.ready(resolve);
  });
  const token = await grecaptcha.enterprise.execute(siteKey, { action: action });
  if (!token) {
    throw new Error('Security verification failed. Please refresh and try again.');
  }
  return token;
}

function getFormStatusElement(form) {
  let status = form.querySelector('#formMessage');
  if (!status) status = form.querySelector('.form-note');
  if (!status) {
    status = document.createElement('p');
    status.className = 'form-note';
    form.appendChild(status);
  }
  status.setAttribute('aria-live', 'polite');
  status.setAttribute('role', 'status');
  return status;
}

function setFormStatus(form, message, state) {
  const el = getFormStatusElement(form);
  el.textContent = message;
  el.classList.remove('form-error', 'form-success');
  if (state === 'error') el.classList.add('form-error');
  if (state === 'success') el.classList.add('form-success');
}

function getSubmitButton(form) {
  return form.querySelector('button[type="submit"]');
}

function setButtonBusy(button, text) {
  if (!button) return;
  if (!button.dataset.originalText) button.dataset.originalText = button.textContent;
  button.disabled = true;
  button.setAttribute('aria-busy', 'true');
  button.textContent = text;
}

function resetButton(button) {
  if (!button) return;
  button.disabled = false;
  button.removeAttribute('aria-busy');
  button.textContent = button.dataset.originalText || 'Submit';
}

function injectHoneypotField(form) {
  if (form.querySelector('input[name="website_hp"]')) return;
  const hp = document.createElement('input');
  hp.type = 'text';
  hp.name = 'website_hp';
  hp.className = 'hp-field';
  hp.tabIndex = -1;
  hp.autocomplete = 'off';
  hp.setAttribute('aria-hidden', 'true');
  form.appendChild(hp);
}

function buildEnquiryPayload(form, config, idempotencyKey, recaptchaToken) {
  const raw = {};
  new FormData(form).forEach(function (value, key) {
    if (value instanceof File) return;
    raw[key] = String(value).trim();
  });

  const email = (raw.email || '').toLowerCase();
  const payload = {
    form_type: config.formType,
    idempotency_key: idempotencyKey,
    source_page: getSourcePagePath(),
    campaign: getAllowlistedCampaign(),
    website_hp: raw.website_hp || '',
    recaptcha_token: recaptchaToken,
    contact: {
      full_name: raw.name || null,
      phone: raw.phone || null,
      email: email || null,
    },
    farm: {
      location: raw.location || null,
      size: raw.size || null,
      current_activities: raw.crop || null,
    },
    service_interest: raw.help || (config.formType === 'FARM_HEALTH_AUDIT' ? 'Farm Health Audit' : (config.formType === 'PRAKUT_ONE_INTEREST' ? 'Prakut One' : null)),
    message: raw.message || null,
  };

  return payload;
}

async function submitPrakutForm(form, config) {
  const button = getSubmitButton(form);
  if (button && button.disabled) return;

  if (!form.checkValidity()) {
    form.reportValidity();
    return;
  }

  const cfg = getPrakutConfig();
  if (!cfg.enquiryUrl || !cfg.publishableKey) {
    setFormStatus(
      form,
      'Online enquiry service is not configured in this environment. Please call +91 98843 06922 or email contact@prakut.com.',
      'error',
    );
    return;
  }

  if (!form.dataset.idempotencyKey) {
    form.dataset.idempotencyKey = generateUuid();
  }
  const idempotencyKey = form.dataset.idempotencyKey;

  try {
    setButtonBusy(button, 'Submitting...');
    setFormStatus(form, 'Submitting your details...', 'pending');

    const recaptchaToken = await getRecaptchaTokenIfLoaded(config.action, cfg.recaptchaSiteKey);
    const body = buildEnquiryPayload(form, config, idempotencyKey, recaptchaToken);

    const response = await fetch(cfg.enquiryUrl, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'apikey': cfg.publishableKey,
        'Authorization': `Bearer ${cfg.publishableKey}`,
        'x-correlation-id': generateUuid(),
      },
      body: JSON.stringify(body),
    });

    const json = await response.json().catch(function () { return null; });
    if (!response.ok || !json || json.error || !json.data) {
      const msg = (json && json.error && json.error.message)
        ? json.error.message
        : 'We could not submit your enquiry right now. Please try again.';
      throw new Error(msg);
    }

    const ref = json.data.audit_number || json.data.lead_number || json.data.subscription_reference || json.data.submission_reference;
    const successText = config.formType === 'NEWSLETTER_SIGNUP'
      ? `Subscribed (${ref}). Thank you for staying updated with Prakut.`
      : `Thank you. Your enquiry has been recorded (Ref: ${ref}). Our team will contact you shortly.`;

    setFormStatus(form, successText, 'success');
    form.reset();
    delete form.dataset.idempotencyKey;

    if (button) {
      const originalText = button.dataset.originalText || 'Submit';
      button.disabled = true;
      button.textContent = '✓ Submitted';
      setTimeout(function () {
        button.textContent = originalText;
        button.disabled = false;
        button.removeAttribute('aria-busy');
      }, 4000);
    }
  } catch (error) {
    // Preserve user-entered values and keep the same idempotencyKey for safe retry
    setFormStatus(form, error.message || 'Something went wrong. Your details are preserved — please retry.', 'error');
    resetButton(button);
  }
}

function setupFormHandlers() {
  Object.keys(PRAKUT_FORMS).forEach(function (formId) {
    const form = document.getElementById(formId);
    if (!form) return;
    const config = PRAKUT_FORMS[formId];
    injectHoneypotField(form);
    const button = getSubmitButton(form);
    if (button && !button.dataset.originalText) {
      button.dataset.originalText = button.textContent;
    }

    // Regenerate idempotency key if user edits fields after a prior error
    form.addEventListener('input', function () {
      if (form.dataset.idempotencyKey && !getSubmitButton(form)?.disabled) {
        form.dataset.idempotencyKey = generateUuid();
      }
    });

    form.onsubmit = null;
    form.addEventListener('submit', function (event) {
      event.preventDefault();
      submitPrakutForm(form, config);
    });
  });
}

document.addEventListener('DOMContentLoaded', function () {
  setupMobileNavigation();
  setupScrollReveal();
  setupTransformationPanel();
  setupTransformationTimeline();
  setupCounters();
  setupActiveNavigation();
  setupFormHandlers();
  hydratePublishedCmsContent();
});
