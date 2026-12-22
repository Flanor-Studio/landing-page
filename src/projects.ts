import discordIcon from './assets/discord.svg?url';

interface DestinationIdentity {
  id: string;
  name: string;
  english: string;
  stop: string;
  color: string;
  description: string;
  icon: string;
}

export interface Project extends DestinationIdentity {
  bazaarUrl: string;
  myketUrl: string;
  aparatId: string;
  teaser?: { video: string; poster: string };
}

const base = import.meta.env.BASE_URL.replace(/\/?$/, '/');

export const projects = [
  {
    id: 'pazelit',
    name: 'پازلیت',
    english: 'Pazelit',
    stop: 'مغازهٔ پازل',
    color: '#e6b660',
    icon: `${base}icons/pazelit.webp`,
    description: 'پازلیت یک بازی معمایی رنگ‌آمیزی است. با کمک سرنخ‌های عددی خانه‌های جدول را رنگ کنید و قطعه‌های تصویر را کنار هم بگذارید.',
    bazaarUrl: 'https://cafebazaar.ir/app/org.pazelit.android',
    myketUrl: 'https://myket.ir/app/org.pazelit.android',
    aparatId: 'naov25z',
    teaser: { video: `${base}media/pazelit.mp4`, poster: `${base}media/pazelit.webp` },
  },
  {
    id: 'kif-koochooloo',
    name: 'کیف کوچولو',
    english: 'Kif Koochooloo',
    stop: 'کیف‌فروشی',
    color: '#ee8f87',
    icon: `${base}icons/kif-koochooloo.webp`,
    description: 'در کیف کوچولو باید وسایل جورواجور را بچرخانید و طوری در کوله‌پشتی جا بدهید که همه جا شوند. معماها از بهار تا زمستان ادامه دارند.',
    bazaarUrl: 'https://cafebazaar.ir/app/com.kifkoochooloo.game',
    myketUrl: 'https://myket.ir/app/com.kifkoochooloo.game',
    aparatId: 'pxbrcdc',
    teaser: { video: `${base}media/kif-koochooloo.mp4`, poster: `${base}media/kif-koochooloo.webp` },
  },
  {
    id: 'lajvardineh',
    name: 'لاجوردینه',
    english: 'Lajvardineh',
    stop: 'کارگاه کاشی',
    color: '#65c8c1',
    icon: `${base}icons/lajvardineh.webp`,
    description: 'لاجوردینه یک بازی جورچین با الهام از کاشی‌کاری ایرانی است. قطعه‌های کاشی را بچرخانید و کنار هم بچینید تا نقش‌های بناهای تاریخی ایران را مرمت کنید.',
    bazaarUrl: 'https://cafebazaar.ir/app/org.kashikari.game',
    myketUrl: 'https://myket.ir/app/org.kashikari.game',
    aparatId: 'vaf6bl5',
    teaser: { video: `${base}media/lajvardineh.mp4`, poster: `${base}media/lajvardineh.webp` },
  },
] as const satisfies readonly Project[];

export const community = {
  id: 'discord',
  name: 'دیسکورد',
  english: 'Discord',
  stop: 'خانهٔ دیسکورد',
  color: '#a6aaff',
  icon: discordIcon,
  description: 'به سرور دیسکورد فلانور بپیوندید، دربارهٔ بازی‌ها گپ بزنید و پیشنهادهایتان را با ما در میان بگذارید.',
  inviteUrl: 'https://discord.gg/XygYDZUmqC',
} as const satisfies DestinationIdentity & { inviteUrl: string };

export type Destination = Project | typeof community;
