// A change supplements an approved identity. It cannot transfer a signed agreement.
type Identity = {legalName:string; authorizedName?:string; constitution?:string};
export function retainsSignedParty(signed:Identity | undefined, proposed:Identity) {
  return Boolean(signed && proposed.legalName === signed.legalName &&
    (!signed.authorizedName || proposed.authorizedName === signed.authorizedName) &&
    (!signed.constitution || proposed.constitution === signed.constitution));
}

export function independentChangeReview(submitter:unknown, reviewer:string, status:unknown) {
  return typeof submitter === "string" && submitter.length>0 && reviewer.length>0 &&
    submitter !== reviewer && status==="submitted";
}
