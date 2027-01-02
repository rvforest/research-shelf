export type ErrorCode =
  | "library_changed"
  | "rate_limited"
  | "not_found"
  | "permission_denied"
  | "library_failure"
  | "metadata_failure"
  | "metadata_not_found"
  | "write_unknown_recheck"
  | "organization_readback_failed"
  | "invalid_collection"
  | "item_rejected"
  | "write_scope_required"
  | "invalid_page"
  | "invalid_item"
  | "group_library_required"
  | "invalid_group_id"
  | "personal_library_required"
  | "unsupported_record"
  | "ambiguous_identity"
  | "duplicate_check_incomplete"
  | "missing_title"
  | "identifier_conflict"
  | "invalid_id"
  | "identifier_mismatch"
  | "unsupported_type"
  | "invalid_xml"
  | "invalid_metadata"
  | "revision_mismatch";

export class Failure extends Error {
  readonly code: ErrorCode;
  readonly retry?: number;
  constructor(code: ErrorCode, retry?: number) {
    super(code);
    this.code = code;
    this.retry = retry;
  }
}
