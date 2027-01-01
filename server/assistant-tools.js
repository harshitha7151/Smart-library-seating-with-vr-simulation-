import { seatStatusSql, neverBookedSeatsSql, effectiveBookingStatus } from "./seat-status.js";
import { seatSearchSql } from "./assistant-search.js";

// These are the only database operations exposed to the structured intent router.
// Arguments come from validated server-side parsing, never from model-generated SQL.
export const readOnlyTools = Object.freeze({
  get_seat_details: (pool,{start,end,floor}) => pool.query(seatStatusSql,[start,end,floor]),
  search_available_seats: async (pool,{start,end,floor}) => {
    const result=await pool.query(seatStatusSql,[start,end,floor]);
    return {...result,matches:result.rows.filter(row=>row.status==="available")};
  },
  search_booked_seats: async (pool,{start,end,floor}) => {
    const result=await pool.query(seatStatusSql,[start,end,floor]);
    return {...result,matches:result.rows.filter(row=>["booked","occupied"].includes(row.status))};
  },
  search_never_booked_seats: (pool,{now,floor}) => pool.query(neverBookedSeatsSql,[now,new Date(+now+1),floor]),
  find_group_seats: (pool,{start,end,floor,table,count,includeAreas}) =>
    pool.query(seatSearchSql,[start,end,floor,table ? [table.toUpperCase()] : null,count,includeAreas]),
  get_my_bookings: (pool,{userId,now}) => pool.query(`SELECT id,seat_id AS "seatId",booked_table_id AS "tableId",booked_table_label AS "tableLabel",booked_floor_number AS "floorNumber",start_at AS "startAt",end_at AS "endAt",checked_in_at AS "checkedInAt" FROM bookings b WHERE user_id=$1 AND ${effectiveBookingStatus("b")}='confirmed' AND end_at>$2 ORDER BY start_at`,[userId,now]),
  get_library_layout: (pool,{floor}) => pool.query(`SELECT floor_number AS "floorNumber",layout,layout->'entrance' AS entrance FROM library_floors WHERE floor_number IN (3,4) AND ($1::smallint IS NULL OR floor_number=$1) ORDER BY floor_number`,[floor]),
});
