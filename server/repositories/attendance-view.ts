import { AttendanceDayModel } from "../models/attendance-engine";
import { FilterQuery } from "mongoose";

type AttendanceViewRequest = {
  op?: "find" | "findOne" | "count" | "aggregate" | "distinct";
  filters?: FilterQuery<any>;
  select?: any;
  sort?: any;
  skip?: number;
  limit?: number;
  pipeline?: any[];
  field?: string;
};

/**
 * Fetch attendance view based on filters.
 * @param filters - Query filters for attendance data.
 * @returns Attendance data matching the filters.
 */
export async function getAttendanceView(input: FilterQuery<any> | AttendanceViewRequest) {
  const req: AttendanceViewRequest = (input && (input as any).op)
    ? (input as AttendanceViewRequest)
    : { op: "find", filters: input as FilterQuery<any> };

  const op = req.op || "find";

  if (op === "aggregate") {
    return AttendanceDayModel.aggregate(req.pipeline || []);
  }

  if (op === "count") {
    return AttendanceDayModel.countDocuments(req.filters || {});
  }

  if (op === "distinct") {
    return AttendanceDayModel.distinct(String(req.field), req.filters || {});
  }

  if (op === "findOne") {
    let query = AttendanceDayModel.findOne(req.filters || {});
    if (req.select) query = query.select(req.select);
    if (req.sort) query = query.sort(req.sort);
    return query.lean();
  }

  let query = AttendanceDayModel.find(req.filters || {});
  if ((req as any).select) query = query.select((req as any).select);
  if ((req as any).sort) query = query.sort((req as any).sort);
  if (typeof (req as any).skip === "number") query = query.skip((req as any).skip);
  if (typeof (req as any).limit === "number") query = query.limit((req as any).limit);
  return query.lean();
}

