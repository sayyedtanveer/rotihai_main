export const choices = [
  ["customerCode","Customer sign-in codes","Send a new code to customers."],
  ["customerSms","Customer App · SMS fallback","Let customers request SMS after a WhatsApp code. WhatsApp stays first. No automatic second message."],
  ["partnerCode","Partner sign-in codes","Send a new code to food partners."],
  ["riderCode","Rider sign-in codes","Send a new code to riders."],
  ["partnerJoin","Partner registration","Let new food partners apply."],
  ["riderJoin","Rider registration","Let new riders apply."],
  ["whatsapp","WhatsApp messages","Send order and delivery updates."],
  ["email","Email notifications","Send updates by email. Password recovery stays available."],
  ["push","App and browser alerts","Notify customers, kitchens and riders."],
  ["hybrid","Hybrid delivery","Use approved delivery options for new orders. Existing deliveries continue."],
  ["analytics","Craving Buddy reports","Collect new searches with permission. Existing records stay available."],
  ["agreements","Agreements","Allow approved staff to change agreements."],
  ["finance","Business finance","Allow approved staff to make finance changes. Checkout taxes stay the same."],
  ["invoices","Create invoices","Issue new invoices. Past invoices stay available."],
] as const;
export type Choice = typeof choices[number][0];
export type SwitchRow = {id:Choice; enabled:boolean; revision:number; reason:string};
