const banglaMessages: Readonly<Record<string, string>> = {
    'Unauthorized': 'আপনার সেশনের মেয়াদ শেষ হয়েছে। আবার লগইন করুন।',
    'Forbidden': 'এই কাজটি করার অনুমতি আপনার নেই।',
    'Order not found': 'অর্ডারটি খুঁজে পাওয়া যায়নি। তালিকা রিফ্রেশ করে আবার দেখুন।',
    'Choose image files to match': 'অর্ডার খুঁজতে ছবির ফাইল বেছে নিন।',
    'Duplicate filenames in selection': 'একই ফাইলের নাম একাধিকবার নির্বাচন করা হয়েছে।',
    'These filenames match multiple orders. Choose the correct order.': 'এই ফাইলের নামগুলো একাধিক অর্ডারের সঙ্গে মিলে গেছে। সঠিক অর্ডারটি বেছে নিন।',
    'Upload a unique, exact filename for every image in the order': 'অর্ডারের প্রতিটি ছবির জন্য আলাদা এবং হুবহু মিলে এমন ফাইলের নাম দিন।',
    'Image filenames must be unique and match the order quantity': 'প্রতিটি ফাইলের নাম আলাদা হতে হবে এবং ফাইলের সংখ্যা অর্ডারের ছবির সংখ্যার সমান হতে হবে।',
    'Each selected service must have micro-services': 'নির্বাচিত প্রতিটি সার্ভিসে কাজের ধাপ থাকতে হবে।',
    'Micro-services must belong to selected services': 'নির্বাচিত কাজের ধাপগুলো সংশ্লিষ্ট সার্ভিসের হতে হবে।',
    'No image filenames were selected. Choose at least one image to take.': 'কোনো ছবি নির্বাচন করা হয়নি। কাজ শুরু করতে অন্তত একটি ছবি বেছে নিন।',
    'Every selected filename must match a registered image in this order exactly.': 'নির্বাচিত প্রতিটি ফাইলের পুরো নাম ও এক্সটেনশন এই অর্ডারে নিবন্ধিত ছবির সঙ্গে হুবহু মিলতে হবে।',
    'Finish editing and approve all registered images in Quality Check before closing this order.': 'অর্ডারটি বন্ধ করার আগে সব নিবন্ধিত ছবির এডিটিং শেষ করে কোয়ালিটি চেকে অনুমোদন করুন।',
    'Complete every required micro-service on every image before marking Quality Check done.': 'কোয়ালিটি চেক সম্পন্ন করার আগে প্রতিটি ছবির সব প্রয়োজনীয় কাজের ধাপ শেষ করুন।',
    'Select at least one step that belongs to this order before saving.': 'সেভ করার আগে এই অর্ডারের অন্তত একটি কাজের ধাপ বেছে নিন।',
    'Choose a production editor.': 'প্রোডাকশন টিমের একজন এডিটর বেছে নিন।',
    'This batch is already assigned to that editor. Choose a different editor.': 'ব্যাচটি ইতিমধ্যে ওই এডিটরের কাছে আছে। অন্য একজন এডিটর বেছে নিন।',
    'Resume this batch during your next scheduled shift or after checking in to approved overtime.': 'পরের নির্ধারিত শিফটে বা অনুমোদিত ওভারটাইমে চেক-ইন করার পর ব্যাচটির কাজ আবার শুরু করুন।',
    'Only submitted or approved images can be sent back for revision. If an editor is still working on an image, release it first.': 'জমা দেওয়া বা অনুমোদিত ছবিই সংশোধনের জন্য ফেরত পাঠানো যায়। কোনো ছবির কাজ চললে সেটি আগে ছেড়ে দিন।',
    'Only images that are waiting for review can be approved. Some of the selected images were already reviewed or are still being edited. Refresh the list and try again.': 'শুধু রিভিউয়ের অপেক্ষায় থাকা ছবি অনুমোদন করা যায়। কিছু ছবি ইতিমধ্যে রিভিউ হয়েছে বা এডিটিং চলছে। তালিকা রিফ্রেশ করে আবার চেষ্টা করুন।',
};

export function getBanglaWorkflowError(error: unknown, fallback: string): string {
    const response = error as { status?: number | string; data?: { message?: unknown } } | null;
    const raw = typeof error === 'string' ? error : response?.data?.message ?? (error instanceof Error ? error.message : undefined);
    const message = typeof raw === 'string' ? raw.trim() : '';

    if (/^[\u0980-\u09ff]/u.test(message)) return message;
    if (Object.hasOwn(banglaMessages, message)) return banglaMessages[message];

    const openBatches = /^This order has (\d+) open production batch(?:es)?\./.exec(message);
    if (openBatches) {
        return `এই অর্ডারে ${Number(openBatches[1]).toLocaleString('bn-BD')}টি ব্যাচ খোলা আছে। অর্ডার বন্ধ করার আগে প্রোডাকশনের টিম অ্যাক্টিভিটি থেকে সেগুলো দেখুন।`;
    }

    if (message.startsWith('Registered images,')) return 'এই অর্ডারের নিবন্ধিত ছবি, ক্লায়েন্ট ও কাজের ধাপ পরিবর্তন করা যাবে না। ভিন্ন ছবি বা কাজের জন্য নতুন অর্ডার তৈরি করুন।';
    if (message.startsWith('This order could not be found')) return banglaMessages['Order not found'];
    if (message.startsWith('This order is closed')) return 'অর্ডারটি বন্ধ আছে। ব্যাচটির পরবর্তী পদক্ষেপের জন্য টিম লিডারের সঙ্গে কথা বলুন।';
    if (message.startsWith('Your account is not linked to a staff profile')) return 'আপনার অ্যাকাউন্টের সঙ্গে স্টাফ প্রোফাইল যুক্ত নেই। যুক্ত করার জন্য এইচআরের সঙ্গে যোগাযোগ করুন।';
    if (message.startsWith('This work could not be found')) return 'এই ব্যাচটি খুঁজে পাওয়া যায়নি। পেজ রিফ্রেশ করে আবার চেষ্টা করুন।';
    if (message.startsWith('You already have an active batch on this order')) return 'এই অর্ডারে আপনার একটি ব্যাচ চলছে। আরেকটি ব্যাচ নেওয়া বা চালু করার আগে চলমান ব্যাচটি জমা দিন, বিরতিতে রাখুন বা ছেড়ে দিন।';
    if (message.startsWith('The selected editor already has an active batch on this order')) return 'এই অর্ডারে নির্বাচিত এডিটরের একটি ব্যাচ চলছে। হস্তান্তরের আগে তাঁকে সেটি জমা দিতে বা বিরতিতে রাখতে বলুন।';
    if (message.startsWith('You are already working on')) return 'আপনার একটি ব্যাচের কাজ চলছে। অন্য ব্যাচ শুরুর আগে চলমান কাজ জমা দিন, বিরতিতে রাখুন বা ছেড়ে দিন।';
    if (message.startsWith("You can't take these images because they are locked")) return 'নির্বাচিত কিছু ছবিতে অন্য এডিটর কাজ করছেন। তাঁকে ছবিগুলো ছেড়ে দিতে বলুন বা টিম লিডারের কাছে পুনরায় বরাদ্দের অনুরোধ করুন।';
    if (message.startsWith('These images are already submitted')) return 'কিছু ছবি ইতিমধ্যে জমা হয়েছে। সেগুলো তালিকা থেকে বাদ দিন বা সংশোধনের জন্য ফেরত পাঠাতে বলুন।';
    if (message.startsWith('This order only covers')) return 'নির্বাচিত নতুন ছবির সংখ্যা অর্ডারের সীমা ছাড়িয়েছে। অতিরিক্ত ফাইল বাদ দিন বা টিম লিডারকে অর্ডারের ছবির সংখ্যা বাড়াতে বলুন।';
    if (response?.status === 401) return banglaMessages.Unauthorized;
    if (response?.status === 403 || message.startsWith('Forbidden:')) return banglaMessages.Forbidden;
    if (response?.status === 'FETCH_ERROR' || response?.status === 'TIMEOUT_ERROR') return 'সার্ভারের সঙ্গে সংযোগ করা যায়নি। ইন্টারনেট সংযোগ দেখে আবার চেষ্টা করুন।';

    return fallback;
}
