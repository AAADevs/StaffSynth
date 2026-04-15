import { AttendanceDayModel } from "../models/attendance-engine";
import { FilterQuery } from "mongoose";

/* ======================================================
   TYPES
====================================================== */

type AttendanceOp = "find" | "findOne" | "count" | "aggregate" | "distinct";

type AttendanceViewRequest = {
  op?: AttendanceOp;

  filters?: FilterQuery<any>;

  select?: Record<string, 0 | 1>;

  sort?: Record<string, 1 | -1>;

  skip?: number;

  limit?: number;

  pipeline?: any[];

  field?: string;
};

/* ======================================================
   CONSTANTS
====================================================== */

const MAX_QUERY_LIMIT = 1000;

/* ======================================================
   MAIN QUERY DISPATCHER
====================================================== */

export async function getAttendanceView(
  input: FilterQuery<any> | AttendanceViewRequest,
) {
  /* Normalize input */

  const req: AttendanceViewRequest =
    input && (input as any).op
      ? (input as AttendanceViewRequest)
      : {
          op: "find",
          filters: input as FilterQuery<any>,
        };

  const op: AttendanceOp = req.op || "find";

  const filters = req.filters || {};

  /* Guard: companyId is required for non-aggregate operations to prevent cross-tenant data leaks */
  if (op !== "aggregate" && op !== "distinct" && !filters.companyId) {
    throw new Error(
      `[attendance-view] companyId is required for op="${op}". Refusing query without tenant isolation.`,
    );
  }

  /* ----------------------------------
     AGGREGATE
  ---------------------------------- */

  if (op === "aggregate") {
    if (!Array.isArray(req.pipeline)) {
      throw new Error("[ATTENDANCE_VIEW] Aggregate requires pipeline");
    }

    return AttendanceDayModel.aggregate(req.pipeline);
  }

  /* ----------------------------------
     COUNT
  ---------------------------------- */

  if (op === "count") {
    return AttendanceDayModel.countDocuments(filters);
  }

  /* ----------------------------------
     DISTINCT
  ---------------------------------- */

  if (op === "distinct") {
    if (!req.field) {
      throw new Error("[ATTENDANCE_VIEW] Distinct requires field");
    }

    return AttendanceDayModel.distinct(String(req.field), filters);
  }

  /* ----------------------------------
     FIND ONE
  ---------------------------------- */

  if (op === "findOne") {
    let query = AttendanceDayModel.findOne(filters);

    if (req.select) {
      query = query.select(req.select);
    }

    if (req.sort) {
      query = query.sort(req.sort);
    }

    return query.lean().exec();
  }

  /* ----------------------------------
     FIND (DEFAULT)
  ---------------------------------- */

  let query = AttendanceDayModel.find(filters);

  if (req.select) {
    query = query.select(req.select);
  }

  if (req.sort) {
    query = query.sort(req.sort);
  } else {
    /* Default sort: newest first */
    query = query.sort({ workDate: -1, _id: -1 });
  }

  if (typeof req.skip === "number" && req.skip >= 0) {
    query = query.skip(req.skip);
  }

  if (typeof req.limit === "number") {
    const safeLimit = Math.min(Math.max(req.limit, 1), MAX_QUERY_LIMIT);

    query = query.limit(safeLimit);
  } else {
    query = query.limit(50);
  }

  return query.lean().exec();
}

// export async function getAttendanceView(
//   input: FilterQuery<any> | AttendanceViewRequest,
// ) {
//   /* Normalize input */
//   const req: AttendanceViewRequest =
//     input && (input as any).op
//       ? (input as AttendanceViewRequest)
//       : {
//           op: "find",
//           filters: input as FilterQuery<any>,
//         };

//   const op: AttendanceOp = req.op || "find";
//   const filters = req.filters || {};

//   /* Guard: companyId is required */
//   if (op !== "aggregate" && op !== "distinct" && !filters.companyId) {
//     throw new Error(
//       `[raw-attendance-view] companyId is required for op="${op}". Refusing query without tenant isolation.`,
//     );
//   }

//   /* ----------------------------------
//      AGGREGATE
//   ---------------------------------- */
//   if (op === "aggregate") {
//     if (!Array.isArray(req.pipeline)) {
//       throw new Error("[RAW_ATTENDANCE_VIEW] Aggregate requires pipeline");
//     }
//     return RawAttendanceLogModel.aggregate(req.pipeline);
//   }

//   /* ----------------------------------
//      COUNT
//   ---------------------------------- */
//   if (op === "count") {
//     return RawAttendanceLogModel.countDocuments(filters);
//   }

//   /* ----------------------------------
//      DISTINCT
//   ---------------------------------- */
//   if (op === "distinct") {
//     if (!req.field) {
//       throw new Error("[RAW_ATTENDANCE_VIEW] Distinct requires field");
//     }
//     return RawAttendanceLogModel.distinct(String(req.field), filters);
//   }

//   /* ----------------------------------
//      FIND ONE
//   ---------------------------------- */
//   if (op === "findOne") {
//     let query = RawAttendanceLogModel.findOne(filters);
//     if (req.select) query = query.select(req.select);
//     if (req.sort) query = query.sort(req.sort);
//     return query.lean().exec();
//   }

//   /* ----------------------------------
//      FIND (DEFAULT)
//   ---------------------------------- */
//   let query = RawAttendanceLogModel.find(filters);

//   if (req.select) {
//     query = query.select(req.select);
//   }

//   if (req.sort) {
//     query = query.sort(req.sort);
//   } else {
//     /* Default sort: newest punch first */
//     query = query.sort({ punchTimeUTC: -1, _id: -1 });
//   }

//   if (typeof req.skip === "number" && req.skip >= 0) {
//     query = query.skip(req.skip);
//   }

//   if (typeof req.limit === "number") {
//     const safeLimit = Math.min(Math.max(req.limit, 1), MAX_QUERY_LIMIT);
//     query = query.limit(safeLimit);
//   } else {
//     query = query.limit(50);
//   }

//   return query.lean().exec();
// }
