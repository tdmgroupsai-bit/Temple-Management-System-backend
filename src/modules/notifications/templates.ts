/**
 * Notification templates (§11.10): `{ key, title, body }` with {{placeholders}}, in English and Hindi.
 * The recipient's DevoteeProfile.preferredLanguage picks the language ("hi" → Hindi, else English).
 */
export type Language = 'en' | 'hi';

interface TemplateText {
  title: string;
  body: string;
}

export interface NotificationTemplate {
  key: string;
  en: TemplateText;
  hi: TemplateText;
}

export const NOTIFICATION_TEMPLATES: NotificationTemplate[] = [
  {
    key: 'auth.otp',
    en: { title: 'Login code', body: 'Your login code is {{code}}. It expires in 5 minutes. Do not share it.' },
    hi: { title: 'लॉगिन कोड', body: 'आपका लॉगिन कोड {{code}} है। यह 5 मिनट में समाप्त होगा। इसे किसी से साझा न करें।' },
  },
  {
    key: 'staff.account_created',
    en: {
      title: 'Welcome to {{templeName}}',
      body: 'Namaste {{name}}, you have been added as {{designation}} at {{templeName}}. Log in with {{loginHint}}.',
    },
    hi: {
      title: '{{templeName}} में स्वागत है',
      body: 'नमस्ते {{name}}, आपको {{templeName}} में {{designation}} के रूप में जोड़ा गया है। {{loginHint}} से लॉगिन करें।',
    },
  },
  {
    key: 'user.password_reset',
    en: {
      title: 'Password reset',
      body: 'Namaste {{name}}, your password was reset by an administrator. Ask them for your temporary password and change it after logging in.',
    },
    hi: {
      title: 'पासवर्ड रीसेट',
      body: 'नमस्ते {{name}}, व्यवस्थापक ने आपका पासवर्ड रीसेट किया है। अस्थायी पासवर्ड उनसे लें और लॉगिन के बाद बदल लें।',
    },
  },
  {
    key: 'leave.requested',
    en: {
      title: 'Leave request',
      body: '{{memberName}} requested {{type}} leave from {{fromDate}} to {{toDate}} at {{templeName}}.',
    },
    hi: {
      title: 'छुट्टी का अनुरोध',
      body: '{{memberName}} ने {{templeName}} में {{fromDate}} से {{toDate}} तक {{type}} छुट्टी का अनुरोध किया है।',
    },
  },
  {
    key: 'leave.approved',
    en: { title: 'Leave approved', body: 'Your leave from {{fromDate}} to {{toDate}} was approved.' },
    hi: { title: 'छुट्टी स्वीकृत', body: '{{fromDate}} से {{toDate}} तक की आपकी छुट्टी स्वीकृत हो गई है।' },
  },
  {
    key: 'leave.rejected',
    en: { title: 'Leave rejected', body: 'Your leave from {{fromDate}} to {{toDate}} was rejected: {{reviewNote}}' },
    hi: { title: 'छुट्टी अस्वीकृत', body: '{{fromDate}} से {{toDate}} तक की आपकी छुट्टी अस्वीकृत हुई: {{reviewNote}}' },
  },
  {
    key: 'expense.submitted',
    en: {
      title: 'Expense submitted',
      body: '{{creatorName}} submitted an expense of ₹{{amount}} ({{category}}) at {{templeName}}.',
    },
    hi: {
      title: 'खर्च प्रस्तुत',
      body: '{{creatorName}} ने {{templeName}} में ₹{{amount}} ({{category}}) का खर्च प्रस्तुत किया है।',
    },
  },
  {
    key: 'expense.approved',
    en: { title: 'Expense approved', body: 'Your expense of ₹{{amount}} ({{category}}) was approved.' },
    hi: { title: 'खर्च स्वीकृत', body: 'आपका ₹{{amount}} ({{category}}) का खर्च स्वीकृत हो गया है।' },
  },
  {
    key: 'expense.rejected',
    en: { title: 'Expense rejected', body: 'Your expense of ₹{{amount}} ({{category}}) was rejected: {{reviewNote}}' },
    hi: { title: 'खर्च अस्वीकृत', body: 'आपका ₹{{amount}} ({{category}}) का खर्च अस्वीकृत हुआ: {{reviewNote}}' },
  },
  {
    key: 'stock.low_digest',
    en: { title: 'Low stock at {{templeName}}', body: '{{count}} item(s) are at or below reorder level: {{items}}.' },
    hi: {
      title: '{{templeName}} में स्टॉक कम',
      body: '{{count}} वस्तु(एँ) पुनः ऑर्डर स्तर पर या उससे कम हैं: {{items}}।',
    },
  },
  {
    key: 'campaign.request_submitted',
    en: {
      title: 'New campaign request',
      body: '{{creatorName}} requested the campaign "{{title}}" at {{templeName}}. Please review it.',
    },
    hi: {
      title: 'नया अभियान अनुरोध',
      body: '{{creatorName}} ने {{templeName}} में "{{title}}" अभियान का अनुरोध किया है। कृपया समीक्षा करें।',
    },
  },
  {
    key: 'campaign.approved',
    en: { title: 'Campaign approved', body: 'Your campaign "{{title}}" was approved. Share it: {{shareUrl}}' },
    hi: { title: 'अभियान स्वीकृत', body: 'आपका अभियान "{{title}}" स्वीकृत हो गया है। साझा करें: {{shareUrl}}' },
  },
  {
    key: 'campaign.rejected',
    en: { title: 'Campaign not approved', body: 'Your campaign "{{title}}" was not approved: {{reason}}' },
    hi: { title: 'अभियान अस्वीकृत', body: 'आपका अभियान "{{title}}" स्वीकृत नहीं हुआ: {{reason}}' },
  },
  {
    key: 'campaign.paused',
    en: { title: 'Campaign paused', body: 'Your campaign "{{title}}" was paused by the temple.' },
    hi: { title: 'अभियान रोका गया', body: 'मंदिर ने आपका अभियान "{{title}}" रोक दिया है।' },
  },
  {
    key: 'campaign.closed',
    en: { title: 'Campaign closed', body: 'Your campaign "{{title}}" is now closed. Pledged: ₹{{pledgedAmount}}.' },
    hi: {
      title: 'अभियान समाप्त',
      body: 'आपका अभियान "{{title}}" समाप्त हो गया है। संकल्पित राशि: ₹{{pledgedAmount}}।',
    },
  },
  {
    key: 'pledge.thank_you',
    en: {
      title: 'Thank you for your pledge',
      body: 'Thank you {{name}} for pledging ₹{{amount}} to "{{campaignTitle}}". Online payment will open soon; the temple will keep you informed.',
    },
    hi: {
      title: 'संकल्प के लिए धन्यवाद',
      body: '{{name}}, "{{campaignTitle}}" के लिए ₹{{amount}} के संकल्प के लिए धन्यवाद। ऑनलाइन भुगतान जल्द शुरू होगा; मंदिर आपको सूचित करेगा।',
    },
  },
  {
    key: 'pledge.received',
    en: { title: 'New pledge', body: '{{donorName}} pledged ₹{{amount}} to your campaign "{{campaignTitle}}".' },
    hi: {
      title: 'नया संकल्प',
      body: '{{donorName}} ने आपके अभियान "{{campaignTitle}}" के लिए ₹{{amount}} का संकल्प लिया है।',
    },
  },
  {
    key: 'booking.requested',
    en: {
      title: 'New hall booking request',
      body: '{{requesterName}} requested {{hallName}} ({{slotName}}) on {{bookingDate}} at {{templeName}}.',
    },
    hi: {
      title: 'नया हॉल बुकिंग अनुरोध',
      body: '{{requesterName}} ने {{templeName}} में {{bookingDate}} को {{hallName}} ({{slotName}}) का अनुरोध किया है।',
    },
  },
  {
    key: 'booking.approved',
    en: {
      title: 'Booking approved',
      body: 'Your booking of {{hallName}} ({{slotName}}) on {{bookingDate}} is approved.',
    },
    hi: { title: 'बुकिंग स्वीकृत', body: '{{bookingDate}} को {{hallName}} ({{slotName}}) की आपकी बुकिंग स्वीकृत है।' },
  },
  {
    key: 'booking.rejected',
    en: {
      title: 'Booking not approved',
      body: 'Your booking request for {{hallName}} ({{slotName}}) on {{bookingDate}} was not approved: {{reason}}',
    },
    hi: {
      title: 'बुकिंग अस्वीकृत',
      body: '{{bookingDate}} को {{hallName}} ({{slotName}}) का आपका बुकिंग अनुरोध स्वीकृत नहीं हुआ: {{reason}}',
    },
  },
  {
    key: 'booking.cancelled',
    en: {
      title: 'Booking cancelled',
      body: 'The booking of {{hallName}} ({{slotName}}) on {{bookingDate}} was cancelled: {{reason}}',
    },
    hi: {
      title: 'बुकिंग रद्द',
      body: '{{bookingDate}} को {{hallName}} ({{slotName}}) की बुकिंग रद्द कर दी गई: {{reason}}',
    },
  },
  {
    key: 'volunteer.added',
    en: { title: 'Welcome, volunteer', body: 'Namaste {{name}}, {{templeName}} has added you as a volunteer.' },
    hi: {
      title: 'स्वयंसेवक के रूप में स्वागत',
      body: 'नमस्ते {{name}}, {{templeName}} ने आपको स्वयंसेवक के रूप में जोड़ा है।',
    },
  },
  {
    key: 'volunteer.approved',
    en: { title: 'Volunteer application approved', body: 'You are now a volunteer at {{templeName}}.' },
    hi: { title: 'स्वयंसेवक आवेदन स्वीकृत', body: 'अब आप {{templeName}} में स्वयंसेवक हैं।' },
  },
  {
    key: 'volunteer.rejected',
    en: { title: 'Volunteer application', body: 'Your volunteer application at {{templeName}} was not approved.' },
    hi: { title: 'स्वयंसेवक आवेदन', body: '{{templeName}} में आपका स्वयंसेवक आवेदन स्वीकृत नहीं हुआ।' },
  },
  {
    key: 'volunteer.campaign_approved',
    en: { title: 'Seva confirmed', body: 'You are confirmed to help with "{{campaignTitle}}" at {{templeName}}.' },
    hi: {
      title: 'सेवा की पुष्टि',
      body: '{{templeName}} में "{{campaignTitle}}" में सहायता के लिए आपकी पुष्टि हो गई है।',
    },
  },
];

const BY_KEY = new Map(NOTIFICATION_TEMPLATES.map((t) => [t.key, t]));

export function getTemplate(key: string): NotificationTemplate {
  const template = BY_KEY.get(key);
  if (!template) throw new Error(`Unknown notification template: ${key}`);
  return template;
}

function fill(text: string, data: Record<string, unknown>): string {
  return text.replace(/\{\{(\w+)\}\}/g, (_m, name: string) => {
    const value = data[name];
    return value === undefined || value === null ? '' : String(value);
  });
}

export function renderTemplate(key: string, language: Language, data: Record<string, unknown>): TemplateText {
  const text = getTemplate(key)[language];
  return { title: fill(text.title, data), body: fill(text.body, data) };
}

/** Placeholder names in the order they appear in the English body (WhatsApp template parameters). */
export function bodyPlaceholders(key: string): string[] {
  return [...getTemplate(key).en.body.matchAll(/\{\{(\w+)\}\}/g)].map((m) => m[1]);
}
