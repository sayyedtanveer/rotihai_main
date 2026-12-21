export const stateChoices:Record<string,string>=Object.fromEntries(Object.entries({
 "01":"Jammu and Kashmir","02":"Himachal Pradesh","03":"Punjab","04":"Chandigarh","05":"Uttarakhand","06":"Haryana","07":"Delhi","08":"Rajasthan","09":"Uttar Pradesh",
 "10":"Bihar","11":"Sikkim","12":"Arunachal Pradesh","13":"Nagaland","14":"Manipur","15":"Mizoram","16":"Tripura","17":"Meghalaya","18":"Assam","19":"West Bengal","20":"Jharkhand","21":"Odisha","22":"Chhattisgarh","23":"Madhya Pradesh","24":"Gujarat","26":"Dadra and Nagar Haveli and Daman and Diu","27":"Maharashtra","29":"Karnataka","30":"Goa","31":"Lakshadweep","32":"Kerala","33":"Tamil Nadu","34":"Puducherry","35":"Andaman and Nicobar Islands","36":"Telangana","37":"Andhra Pradesh","38":"Ladakh","97":"Other Territory"
}).sort(([a],[b])=>a.localeCompare(b)).map(([k,v])=>[k,k+" · "+v]));
export const legalChoices=["Individual","Sole proprietorship","Partnership","LLP","Private limited company","Public limited company","Trust","Society","HUF","Co-operative society"];
export const companyFields=[
 ["name","Company legal name","Use the name on the registration certificate."],
 ["constitution","Legal constitution","Choose the registered business structure."],
 ["stateCode","Registration state or UT","The first two digits of the GSTIN must match."],
 ["gstin","Company GSTIN","Enter the 15 characters from the registration. PAN is derived automatically."],
 ["address","Registered address","Use the complete address printed on invoices."],
 ["fssai","FSSAI number","Optional for non-food services. Enter 14 digits for restaurant service."],
 ["entity","Company reference","Stable reference from the company register. Select this company by name in future rules."]
] as const;
