export type Lang = 'en' | 'hi' | 'mr'

export const LANG_NAMES: Record<Lang, string> = { en: 'English', hi: 'हिंदी', mr: 'मराठी' }
export const SPEECH_LOCALE: Record<Lang, string> = { en: 'en-IN', hi: 'hi-IN', mr: 'mr-IN' }

type Dict = Record<string, [string, string, string]> // [en, hi, mr]

const D: Dict = {
  tagline: [
    'Your Personal Intelligence. Your Digital Companion.',
    'आपकी निजी बुद्धिमत्ता। आपका डिजिटल साथी।',
    'तुमची वैयक्तिक बुद्धिमत्ता. तुमचा डिजिटल सोबती.',
  ],
  dashboard: ['Dashboard', 'डैशबोर्ड', 'डॅशबोर्ड'],
  chat: ['AI Chat', 'AI चैट', 'AI चॅट'],
  voice: ['Voice Assistant', 'वॉइस असिस्टेंट', 'व्हॉइस असिस्टंट'],
  memory: ['Personal Memory', 'निजी मेमोरी', 'वैयक्तिक मेमरी'],
  vision: ['AI Vision', 'AI विज़न', 'AI व्हिजन'],
  computer: ['Computer Control', 'कंप्यूटर कंट्रोल', 'संगणक नियंत्रण'],
  search: ['Internet Search', 'इंटरनेट खोज', 'इंटरनेट शोध'],
  files: ['File Intelligence', 'फ़ाइल इंटेलिजेंस', 'फाइल इंटेलिजन्स'],
  tasks: ['Task Automation', 'टास्क ऑटोमेशन', 'टास्क ऑटोमेशन'],
  email: ['Email Assistant', 'ईमेल असिस्टेंट', 'ईमेल असिस्टंट'],
  agents: ['AI Agents', 'AI एजेंट', 'AI एजंट'],
  missions: ['Mission Control', 'मिशन कंट्रोल', 'मिशन कंट्रोल'],
  activity: ['Activity History', 'गतिविधि इतिहास', 'क्रियाकलाप इतिहास'],
  settings: ['Settings & Security', 'सेटिंग्स और सुरक्षा', 'सेटिंग्ज आणि सुरक्षा'],
  welcome: ['Welcome back', 'वापसी पर स्वागत है', 'पुन्हा स्वागत आहे'],
  statusOnline: ['Online', 'ऑनलाइन', 'ऑनलाइन'],
  statusThinking: ['Thinking…', 'सोच रही हूँ…', 'विचार करत आहे…'],
  statusListening: ['Listening…', 'सुन रही हूँ…', 'ऐकत आहे…'],
  statusOffline: ['AI key not set', 'AI कुंजी सेट नहीं है', 'AI की सेट नाही'],
  askAnything: ['Ask AKSHU anything…', 'AKSHU से कुछ भी पूछें…', 'AKSHU ला काहीही विचारा…'],
  send: ['Send', 'भेजें', 'पाठवा'],
  voiceOn: ['Voice on', 'आवाज़ चालू', 'आवाज चालू'],
  voiceOff: ['Voice off', 'आवाज़ बंद', 'आवाज बंद'],
  listening: ['Listening… speak now', 'सुन रही हूँ… बोलिए', 'ऐकत आहे… बोला'],
  listen: ['Speak', 'बोलें', 'बोला'],
  stop: ['Stop', 'रोकें', 'थांबा'],
  recentChats: ['Recent conversations', 'हाल की बातचीत', 'अलीकडील संभाषणे'],
  activeTasks: ['Active tasks', 'सक्रिय कार्य', 'सक्रिय कामे'],
  quickActions: ['Quick actions', 'त्वरित कार्य', 'जलद क्रिया'],
  newChat: ['New chat', 'नई चैट', 'नवीन चॅट'],
  memories: ['memories', 'यादें', 'आठवणी'],
  loading: ['Loading…', 'लोड हो रहा है…', 'लोड होत आहे…'],
  save: ['Save', 'सेव करें', 'जतन करा'],
  cancel: ['Cancel', 'रद्द करें', 'रद्द करा'],
  delete: ['Delete', 'हटाएँ', 'हटवा'],
  add: ['Add', 'जोड़ें', 'जोडा'],
  signOut: ['Sign out', 'साइन आउट', 'साइन आउट'],
  online: ['Online', 'ऑनलाइन', 'ऑनलाइन'],
  jervisEdition: ['J.A.R.V.I.S. Edition', 'J.A.R.V.I.S. Edition', 'J.A.R.V.I.S. Edition'],
  systemOverview: ['System overview', 'सिस्टम अवलोकन', 'सिस्टम विहंगावलोकन'],
  gaugeTasks: ['Tasks', 'कार्य', 'कामे'],
  gaugeMemories: ['Memories', 'यादें', 'आठवणी'],
  gaugeActivity: ['Activity', 'गतिविधि', 'क्रियाकलाप'],
  gaugeAI: ['AI core', 'AI कोर', 'AI कोर'],
  howCanIHelp: ['How can I help you today?', 'मैं आपकी कैसे मदद कर सकती हूँ?', 'मी तुम्हाला कशी मदत करू शकते?'],
  seeAll: ['See all', 'सभी देखें', 'सर्व पहा'],
  viewMemories: ['View memories', 'यादें देखें', 'आठवणी पहा'],
}

export function t(lang: Lang, key: keyof typeof D | string): string {
  const row = D[key]
  if (!row) return key
  return lang === 'hi' ? row[1] : lang === 'mr' ? row[2] : row[0]
}
