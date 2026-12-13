import { z } from "zod";
import { HideCompanyInput, Id, ProfileRef } from "../../contracts/types";
import { applyToListing, deleteApplication, undoApply } from "./applications";
import { hideCompany, hideListing, listHiddenCompanies, unhideCompany, unhideListing } from "./hidden";
import { data, endpoint, parse } from "./http";

const empty = () => new Response(null, { status: 204 });
const Version = z.string().regex(/^\d{1,9}$/, "Use a whole number.").transform(Number);
const CompanyKeyParam = z.string().trim().min(1).max(2000);

export const listingHidePost = endpoint(async (req, { id }) => {
  const listingId = Id.parse(id);
  hideListing((await parse(ProfileRef, req)).profileId, listingId);
  return empty();
});
export const listingHideDelete = endpoint((_, { id }, q) => {
  unhideListing(Id.parse(q.get("profileId")), Id.parse(id));
  return empty();
});
export const listingApplyPost = endpoint(async (req, { id }) => {
  const listingId = Id.parse(id);
  return data(applyToListing((await parse(ProfileRef, req)).profileId, listingId));
});
/** DELETE ?applicationId=&expectedVersion= undoes an apply that moved the listing from Saved, as Undo on Jobs uses. */
export const listingApplyDelete = endpoint((_, { id }, q) =>
  data(undoApply(Id.parse(q.get("applicationId")), Id.parse(id), Version.parse(q.get("expectedVersion")))));
export const hiddenCompaniesGet = endpoint((_, __, q) => data(listHiddenCompanies(Id.parse(q.get("profileId")))));
export const hiddenCompaniesPost = endpoint(async req => {
  const { profileId, company } = await parse(HideCompanyInput, req);
  return data(hideCompany(profileId, company));
});
export const hiddenCompaniesDelete = endpoint((_, __, q) => {
  unhideCompany(Id.parse(q.get("profileId")), CompanyKeyParam.parse(q.get("company")));
  return empty();
});
/** ?expectedVersion= makes the delete fail with a conflict if the application changed, as Undo on Jobs relies on. */
export const appDelete = endpoint((_, { id }, q) => {
  const version = q.get("expectedVersion");
  deleteApplication(Id.parse(id), version === null ? undefined : Version.parse(version));
  return empty();
});
