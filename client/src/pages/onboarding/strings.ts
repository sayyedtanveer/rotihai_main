export type Locale = "en" | "hi";

export const copy = {
  en: {
    welcome: "Bring your kitchen to RotiHai",
    intro: "Share your signature dishes with more people. We’ll guide you from your first details to review.",
    setupLabel: "Partner setup",
    setupStep: "Registration step",
    previewTitle: "What happens next",
    previewPhone: "Verify your mobile number",
    previewMenu: "Add your kitchen details and first dish",
    previewReview: "Send your application to RotiHai",
    start: "Start Your Kitchen",
    resume: "Continue Application",
    invite: "I have an invitation",
    kitchen: "What kind of kitchen do you run?",
    home: "Home Chef",
    hotel: "Hotel or restaurant",
    phone: "Mobile number",
    phoneHelp: "We’ll send a six-digit code to verify this number.",
    sendCode: "Send verification code",
    code: "Verification code",
    verify: "Verify my number",
    identity: "Set up your Partner sign-in",
    resumeTitle: "Pick up where you left off",
    name: "Your name or business name",
    email: "Email",
    username: "Username",
    password: "Password",
    category: "Main food category",
    register: "Create my application",
    back: "Back",
    resend: "Send a new code",
    working: "One moment…",
  },
  hi: {
    welcome: "Apni kitchen RotiHai par laayein",
    intro: "Apni khaas dishes aur logon tak pahunchayein. Details bharne se review tak hum aapko guide karenge.",
    setupLabel: "Partner setup",
    setupStep: "Registration ka step",
    previewTitle: "Aage kya hoga",
    previewPhone: "Apna mobile number verify karein",
    previewMenu: "Kitchen ki details aur pehli dish add karein",
    previewReview: "Application RotiHai ko bhejein",
    start: "Apni kitchen shuru karein",
    resume: "Application jaari rakhein",
    invite: "Mere paas invitation hai",
    kitchen: "Aap kaunsi kitchen chalate hain?",
    home: "Home Chef",
    hotel: "Hotel ya restaurant",
    phone: "Mobile number",
    phoneHelp: "Is number ko verify karne ke liye hum chhe ankon ka code bhejenge.",
    sendCode: "Verification code bhejein",
    code: "Verification code",
    verify: "Mera number verify karein",
    identity: "Apna Partner sign-in banayein",
    resumeTitle: "Application wahin se jaari rakhein",
    name: "Aapka ya business ka naam",
    email: "Email",
    username: "Username",
    password: "Password",
    category: "Main food category",
    register: "Meri application banayein",
    back: "Wapas",
    resend: "Naya code bhejein",
    working: "Ek pal…",
  },
} satisfies Record<Locale, Record<string, string>>;

export const wizardCopy = {
  en: {
    progress: "Your progress", completed: "completed", left: "left", steps: "View all steps",
    step: "Your step", required: "Required for approval", optional: "Optional",
    save: "Save step", saving: "Saving…", saved: "Saved.", unsaved: "Unsaved changes",
    next: "Next incomplete step", review: "Review and submit", submit: "Submit application",
    consent: "I consent to RotiHai storing this information privately and using it to review my application.",
  },
  hi: {
    progress: "Aapki progress", completed: "poore", left: "baaki", steps: "Sabhi steps dekhein",
    step: "Aapka step", required: "Approval ke liye zaroori", optional: "Agar laagu ho",
    save: "Step save karein", saving: "Save ho raha hai…", saved: "Save ho gaya.", unsaved: "Badlaav abhi save nahi hue",
    next: "Agla baaki step", review: "Check karke bhejein", submit: "Application bhejein",
    consent: "Main RotiHai ko ye jaankari surakshit rakhne aur application review mein istemaal karne ki izin deta/deti hoon.",
  },
} satisfies Record<Locale, Record<string, string>>;

export const stepHindi: Record<string, string> = {
  legal_identity: "Kanooni pehchaan", verified_mobile: "Verified mobile number", business_profile: "Aapki kitchen ki jaankari",
  confirmed_kitchen: "Business aur kitchen ka pata", fssai_standing: "FSSAI registration ya licence", tax_profile: "Tax ki jaankari",
  permissions_review: "Zaroori permissions", food_safety: "Khaane ki suraksha", menu_readiness: "Menu aur taiyaari",
  delivery_configuration: "Delivery aur business ki shartein", bank_beneficiary: "Bank aur payment ki jaankari",
  age_eligibility: "Aapki janm tareekh", service_area: "Aapka delivery ilaaka", emergency_contact: "Emergency contact",
  driving_licence: "Driving licence", vehicle_registration: "Gaadi ka registration", vehicle_insurance: "Gaadi ka insurance",
  pollution_certificate_review: "Pollution certificate", rider_safety: "Delivery aur sadak ki suraksha",
  equipment_readiness: "Delivery ka samaan", tax_and_benefits_review: "Tax aur benefits",
  agreement: "Agreement padhein aur sweekar karein",
};


export const riderStartCopy = {
  en: {
    setupLabel: "Rider setup", welcome: "Earn with RotiHai", intro: "Deliver meals in your area and track your earnings. Once RotiHai approves and activates your account, you can start delivering.",
    start: "Start Registration", resume: "Continue Application", invite: "I Have an Invitation",
    name: "Your full name", previewMenu: "Pick your delivery area and add documents", identity: "Set up your delivery account",
    mode: "How will you deliver?", pickMode: "Choose a delivery method", bicycle: "Bicycle", motorbike: "Motorbike",
    signIn: "Already a Rider? Sign In",
    step: "Step",
    testNumberHelp: "Enter a mobile number on your USB pilot list. This build sends no SMS.",
    testNumberRequired: "Couldn’t send a test code. Check that the USB pilot is running and your number is on its list.",
  },
  hi: {
    setupLabel: "राइडर सेटअप", welcome: "RotiHai के साथ कमाएँ", intro: "अपने इलाके में खाना पहुँचाएँ और कमाई का हिसाब देखें। RotiHai की मंज़ूरी और अकाउंट चालू होने के बाद आप डिलीवरी शुरू कर सकते हैं।",
    start: "रजिस्ट्रेशन शुरू करें", resume: "आवेदन जारी रखें", invite: "मेरे पास निमंत्रण है",
    name: "आपका पूरा नाम", previewMenu: "डिलीवरी इलाका चुनें और दस्तावेज़ जोड़ें", identity: "अपना डिलीवरी अकाउंट बनाएँ",
    mode: "आप डिलीवरी कैसे करेंगे?", pickMode: "डिलीवरी का तरीका चुनें", bicycle: "साइकिल", motorbike: "मोटरबाइक",
    signIn: "पहले से राइडर हैं? साइन इन करें",
    step: "चरण",
    testNumberHelp: "USB पायलट सूची में शामिल मोबाइल नंबर डालें। इस बिल्ड से SMS नहीं भेजा जाएगा।",
    testNumberRequired: "टेस्ट कोड नहीं भेजा जा सका। जाँचें कि USB पायलट चालू है और आपका नंबर सूची में है।",
  },
} as const;


export const riderReferenceCopy: Record<string, Record<Locale, { label: string; help: string }>> = {
  driving_licence: {
    en: { label: "Driving licence number", help: "Copy the full DL number printed on your licence. Upload a clear photo or PDF of the same licence so the reviewer can match the number." },
    hi: { label: "Driving licence number", help: "Licence par diya poora DL number likhein. Usi licence ki saaf photo ya PDF upload karein, taaki reviewer number mila sake." },
  },
  vehicle_registration: {
    en: { label: "Vehicle registration number", help: "Enter the registration number shown on your RC, the same number displayed on your vehicle’s plate. Upload the RC for that vehicle." },
    hi: { label: "Gaadi ka registration number", help: "RC par likha registration number daalein. Ye gaadi ki number plate se match hona chahiye. Usi gaadi ki RC upload karein." },
  },
  vehicle_insurance: {
    en: { label: "Insurance policy number", help: "Copy the policy number from the insurance document for your delivery vehicle. Upload the page that shows the policy number and validity dates." },
    hi: { label: "Insurance policy number", help: "Delivery ke liye istemaal hone wali gaadi ki insurance policy ka number likhein. Policy number aur validity dates wala page upload karein." },
  },
  pollution_certificate_review: {
    en: { label: "PUC certificate number", help: "Copy the certificate number from your Pollution Under Control (PUC) document. Upload the certificate showing the vehicle number and expiry date." },
    hi: { label: "PUC certificate number", help: "Pollution Under Control (PUC) certificate ka number likhein. Gaadi ka number aur expiry date dikhane wala certificate upload karein." },
  },
  equipment_readiness: {
    en: { label: "Equipment you have ready", help: "Briefly list the equipment you actually have for deliveries. For example, ‘Insulated delivery bag and helmet ready.’" },
    hi: { label: "Delivery ke liye taiyaar samaan", help: "Jo samaan aapke paas taiyaar hai, uski chhoti list likhein. Jaise, ‘Insulated delivery bag aur helmet taiyaar hain.’" },
  },
  tax_and_benefits_review: {
    en: { label: "Tax and benefits review note", help: "Write a short note about what you reviewed or any help you need. For example, ‘Reviewed the payout terms. I need help understanding tax deductions.’ Keep PAN, Aadhaar and bank details out of this note." },
    hi: { label: "Tax aur benefits ke baare mein note", help: "Jo terms aapne padhi hain ya jis baat par madad chahiye, woh likhein. Jaise, ‘Payout terms padhi hain. Tax deduction samajhne mein madad chahiye.’ Is note mein PAN, Aadhaar ya bank details share karne se bachein." },
  },
};


export const setupPlaceholders: Record<string, string> = {
  phone: "10-digit mobile number", code: "6-digit verification code", name: "Name as shown on your documents",
  email: "name@example.com", username: "e.g. anitaskitchen", invitation: "Paste the code from your invitation",
};

export const applicationPlaceholders: Record<string, string> = {
  legalName: "Name as shown on your ID", authorizedName: "Full name of the authorized person",
  constitution: "e.g. Sole proprietorship", mobile: "10-digit mobile number", name: "Contact’s full name",
  beneficiary: "Name as shown on the bank account", account: "Bank account number", ifsc: "e.g. ICIC0000007",
  publicName: "e.g. Anita’s Kitchen", email: "kitchen@example.com", cuisines: "e.g. Punjabi, Gujarati",
  signatureDishes: "e.g. Dal tadka, Aloo paratha", pan: "e.g. ABCDE1234F", gstin: "15-character GSTIN",
  building: "e.g. Flat 4, Rose Apartments", street: "e.g. MG Road", area: "e.g. Shivaji Nagar",
  city: "e.g. Pune", pincode: "e.g. 411005", pickupInstructions: "e.g. Use the side entrance",
  number: "14-digit FSSAI number", officialReference: "Reference printed on the FSSAI document",
  declaredStanding: "e.g. Current registration", hours: "e.g. Mon–Sat, 9 am–6 pm",
  preparationMinutes: "e.g. 30", dailyCapacity: "e.g. 25", allergens: "e.g. Wheat, milk, peanuts",
  lunchMinNoticeHours: "e.g. 2", dinnerMinNoticeHours: "e.g. 3",
  foodPayoutBasis: "Enter the agreed payout basis", settlementCycle: "Enter the agreed payout schedule",
  commissionPolicy: "Enter the agreed commission terms", cancellationAndRefundTerms: "Summarize the agreed cancellation and refund terms",
  hybridPolicyReference: "Reference from your delivery policy", reference: "Enter the reference or a short note",
};

export const referencePlaceholders: Record<string, string> = {
  driving_licence: "Number printed on your licence", vehicle_registration: "e.g. MH12AB1234",
  vehicle_insurance: "Number printed on your policy", pollution_certificate_review: "Number printed on your PUC certificate",
  equipment_readiness: "e.g. Insulated bag and helmet ready", tax_and_benefits_review: "e.g. I reviewed the payout terms",
  permissions_review: "Name or reference of the permission", food_safety: "Summarize the safety measures in place",
};
