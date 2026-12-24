export const messages = {
  ar: {
    title: "الطلبات في Google Sheets", subtitle: "يُكتب كل طلب في ملفك خلال دقائق، ويتغيّر سطره مع حالته.",
    waiting: "طلبات تنتظر الكتابة", file: "الملف", open: "فتح الملف", none: "لم تضع رابط الملف بعد", check: "تجربة الربط", settings: "الإعدادات",
    works: "الربط يعمل.", works_note_zero: "الملف فارغ وجاهز.", works_note_one: "في الملف طلب واحد.", works_note_two: "في الملف طلبان.", works_note_few: "في الملف {count} طلبات.", works_note_many: "في الملف {count} طلبًا.", works_note_other: "في الملف {count} طلب.",
    keep: "يمكنك ترتيب الأسطر وإضافة أعمدة بعد العمود الأخير. لا تغيّر العمود الأول: به نجد كل طلب.", failed: "تعذّر ذلك. حاول مرة أخرى.",
    SHEET_KEY: "المفتاح غير صالح. الصق ملف JSON الذي أعطتك إياه Google كاملًا.", SHEET_LINK: "لا يوجد ملف Google Sheets بهذا الرابط.", SHEET_SHARE: "شارك الملف مع بريد حساب الخدمة، كمحرّر.", SHEET_TAB: "لا توجد ورقة بهذا الاسم في الملف.", SHEET_GOOGLE: "لم تجب Google. حاول بعد قليل.", EXTENSION_NOT_CONFIGURED: "أضف مفتاح حساب الخدمة أولًا.",
  },
  en: {
    title: "Orders in Google Sheets", subtitle: "Every order is written to your file within minutes, and its line changes with its status.",
    waiting: "Orders waiting to be written", file: "File", open: "Open the file", none: "No link to a file yet", check: "Check the link", settings: "Settings",
    works: "The link works.", works_note_zero: "The file is empty and ready.", works_note_one: "The file holds {count} order.", works_note_other: "The file holds {count} orders.",
    keep: "You can sort the lines and add columns after the last one. Leave the first column as it is: each order is found by it.", failed: "That didn't work. Try again.",
    SHEET_KEY: "The key is not valid. Paste the whole JSON file Google gave you.", SHEET_LINK: "There is no Google Sheets file at this link.", SHEET_SHARE: "Share the file with the service account's email, as an editor.", SHEET_TAB: "The file has no tab with this name.", SHEET_GOOGLE: "Google did not answer. Try again in a moment.", EXTENSION_NOT_CONFIGURED: "Add the service account's key first.",
  },
  fr: {
    title: "Commandes dans Google Sheets", subtitle: "Chaque commande s'écrit dans votre fichier en quelques minutes, et sa ligne suit son état.",
    waiting: "Commandes en attente d'écriture", file: "Fichier", open: "Ouvrir le fichier", none: "Pas encore de lien vers un fichier", check: "Vérifier le lien", settings: "Réglages",
    works: "Le lien fonctionne.", works_note_zero: "Le fichier est vide et prêt.", works_note_one: "Le fichier contient {count} commande.", works_note_many: "Le fichier contient {count} commandes.", works_note_other: "Le fichier contient {count} commandes.",
    keep: "Vous pouvez trier les lignes et ajouter des colonnes après la dernière. Laissez la première colonne telle quelle : elle sert à retrouver chaque commande.", failed: "Cela n'a pas marché. Réessayez.",
    SHEET_KEY: "La clé n'est pas valide. Collez tout le fichier JSON donné par Google.", SHEET_LINK: "Aucun fichier Google Sheets à ce lien.", SHEET_SHARE: "Partagez le fichier avec l'e-mail du compte de service, en éditeur.", SHEET_TAB: "Le fichier n'a pas d'onglet de ce nom.", SHEET_GOOGLE: "Google n'a pas répondu. Réessayez dans un instant.", EXTENSION_NOT_CONFIGURED: "Ajoutez d'abord la clé du compte de service.",
  },
} as const;
