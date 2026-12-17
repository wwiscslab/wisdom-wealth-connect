# CampusOne API contract

The frontend and backend must follow this contract exactly. All routes are prefixed with `/api`.

## Conventions

- JSON body unless a route is marked `multipart/form-data`.
- Auth uses an httpOnly cookie `school_token` plus CSRF protection. The frontend sends `x-csrf-token` on every non-GET request.
- Success envelope: `{ "success": true, "data": <payload>, "message"?: string }`.
- Error envelope: `{ "success": false, "error": { "code": "VALIDATION_ERROR", "message": string, "details"?: unknown } }`.
- Lists: `{ "items": [], "total": 0, "page": 1, "pageSize": 20 }`.
- Dates are `YYYY-MM-DD`. Timestamps are ISO strings.
- IDs are UUID strings.
- Numeric grades are integers. Percentages are numbers rounded to 2 decimals.
- Permission errors return `403`; unauthenticated requests return `401`.

## Roles

`admin`, `teacher`, `student`, `parent`.

- Admin: full access.
- Teacher: assigned classes/subjects only.
- Student: own records only.
- Parent: linked children only.

## Auth

| Method | Route | Body | Data |
|---|---|---|---|
| POST | `/auth/login` | `{ email, password }` | `{ user, csrfToken }` |
| POST | `/auth/logout` | – | `{ loggedOut: true }` |
| GET | `/auth/me` | – | `{ user }` |
| POST | `/auth/change-password` | `{ currentPassword, newPassword }` | `{ changed: true }` |

`user` shape:

```json
{
  "id": "uuid",
  "email": "admin@wisdomwealthconnect.com",
  "fullName": "School Administrator",
  "role": "admin",
  "phone": null,
  "studentId": null,
  "teacherId": null,
  "parentId": null,
  "mustChangePassword": false
}
```

## Meta / reference data

`GET /meta` returns:

```json
{
  "classes": [{ "id": "uuid", "name": "Class IX A", "gradeLevel": 9, "section": "A", "academicYearId": "uuid" }],
  "subjects": [{ "id": "uuid", "name": "English", "code": "ENG", "type": "Theory" }],
  "exams": [{ "id": "uuid", "name": "Half Yearly 2026", "examType": "Half Yearly", "isPublished": true }],
  "academicYears": [{ "id": "uuid", "name": "2026-27", "isCurrent": true }],
  "teachers": [{ "id": "uuid", "fullName": "Ms. Sharma", "userId": "uuid" }],
  "buses": [{ "id": "uuid", "busNo": "BUS-01", "routeName": "City Centre" }]
}
```

## Dashboard

`GET /dashboard` returns role-aware data:

```json
{
  "stats": {
    "students": 248,
    "teachers": 32,
    "todayAttendance": { "present": 231, "absent": 11, "late": 6, "total": 248, "percentage": 93.15 },
    "homework": { "pending": 18, "submitted": 42, "overdue": 5 },
    "averagePerformance": 78.4,
    "averageAttendance": 94.2
  },
  "charts": {
    "attendanceTrend": [{ "date": "2026-12-01", "present": 230, "absent": 18 }],
    "performanceBySubject": [{ "subject": "Math", "average": 82.5 }],
    "classPerformance": [{ "className": "IX A", "average": 79.2 }]
  },
  "recent": {
    "homework": [],
    "observations": [],
    "attendance": []
  },
  "alerts": [{ "id": "uuid", "type": "warning", "message": "5 students below 40% in Mathematics" }]
}
```

## Students

| Method | Route | Notes |
|---|---|---|
| GET | `/students?search=&classId=&page=&pageSize=` | Role-scoped list |
| GET | `/students/:id` | Full profile |
| POST | `/students` | Admin |
| PATCH | `/students/:id` | Admin |
| DELETE | `/students/:id` | Admin; soft-delete via `active=false` |
| POST | `/students/:id/link-parent` | `{ parentId, relation }` |

Student list item:

```json
{
  "id": "uuid",
  "admissionNo": "ICSE-2026-001",
  "firstName": "Aarav",
  "lastName": "Sharma",
  "fullName": "Aarav Sharma",
  "className": "Class IX A",
  "classId": "uuid",
  "email": "aarav@student.test",
  "phone": "9876543210",
  "active": true
}
```

`GET /students/:id` returns:

```json
{
  "student": { "...StudentListItem", "dateOfBirth": "2011-04-12", "gender": "Male", "address": "..." },
  "parents": [{ "id": "uuid", "fullName": "Mr. Sharma", "relation": "Father", "phone": "...", "email": "..." }],
  "academic": [{ "examName": "Unit Test 1", "subject": "English", "marksObtained": 78, "maxMarks": 100, "percentage": 78, "grade": "B+" }],
  "attendanceSummary": { "percentage": 94.2, "present": 120, "absent": 8, "total": 128 },
  "homework": [],
  "observations": [],
  "bus": { "busNo": "BUS-01", "routeName": "City Centre", "pickupStop": "Park Gate" }
}
```

## Teachers, parents, users

| Method | Route | Notes |
|---|---|---|
| GET | `/teachers?search=&page=&pageSize=` | Read allowed to admin/teacher |
| POST | `/teachers` | Admin; creates linked user account |
| PATCH | `/teachers/:id` | Admin |
| DELETE | `/teachers/:id` | Admin; deactivates |
| GET | `/parents?search=&page=&pageSize=` | Admin/teacher |
| POST | `/parents` | Admin; creates linked user account |
| PATCH | `/parents/:id` | Admin |
| DELETE | `/parents/:id` | Admin; deactivates |
| GET | `/users?role=&search=&page=&pageSize=` | Admin |
| POST | `/users` | Admin: `{ fullName, email, password, role, phone? }` |
| PATCH | `/users/:id` | Admin |
| DELETE | `/users/:id` | Admin; deactivates |
| GET | `/assignments` | Admin sees all; teachers see only their own |
| POST | `/assignments` | Admin: `{ teacherId, classId, subjectId, academicYearId }` |
| DELETE | `/assignments/:id` | Admin; removes a teacher assignment |

## Homework

| Method | Route | Notes |
|---|---|---|
| GET | `/homework?studentId=&classId=&subjectId=&status=&page=&pageSize=` | Role-scoped |
| GET | `/homework/:id` | Detail with submissions |
| POST | `/homework` | Admin/teacher, `multipart/form-data`: `title,description,subjectId,classId,dueDate,files[]` |
| PATCH | `/homework/:id` | Admin/teacher, JSON or multipart |
| DELETE | `/homework/:id` | Admin/teacher |
| POST | `/homework/:id/submission` | Student, multipart: `notes,file` |
| PATCH | `/homework/:id/submission/:submissionId` | Teacher: `{ status, remarks }` |

Homework item:

```json
{
  "id": "uuid",
  "title": "Quadratic equations worksheet",
  "description": "Solve questions 1-20",
  "subject": "Mathematics",
  "subjectId": "uuid",
  "className": "Class IX A",
  "classId": "uuid",
  "teacherName": "Ms. Sharma",
  "dueDate": "2026-12-20",
  "attachments": [{ "id": "uuid", "fileName": "worksheet.pdf", "url": "/uploads/..." }],
  "submissions": [{ "id": "uuid", "studentId": "uuid", "studentName": "Aarav Sharma", "status": "submitted", "submittedAt": "...", "fileName": null, "remarks": null }],
  "statusForViewer": "pending",
  "createdAt": "..."
}
```

Submission statuses: `pending`, `submitted`, `late`, `graded`.

## Teacher observations

| Method | Route | Notes |
|---|---|---|
| GET | `/observations?studentId=&teacherId=&subjectId=&from=&to=&page=&pageSize=` | Role-scoped |
| GET | `/observations/:id` | Detail |
| POST | `/observations` | Teacher/admin |
| PATCH | `/observations/:id` | Author teacher/admin |
| DELETE | `/observations/:id` | Author teacher/admin |

Body/response fields: `studentId, subjectId, observationDate, academicPerformance, behaviour, discipline, participation, strengths, improvementAreas, notes, rating` where rating is 1-5. Text fields use camelCase in JSON.

## Marks and report cards

| Method | Route | Notes |
|---|---|---|
| GET | `/exams` | All published exams; admin sees all |
| POST | `/exams` | Admin |
| PATCH | `/exams/:id` | Admin |
| DELETE | `/exams/:id` | Admin |
| GET | `/marks?studentId=&classId=&examId=&subjectId=` | Role-scoped |
| POST | `/marks/bulk` | Teacher/admin: `{ examId, marks: [{ studentId, subjectId, marksObtained, maxMarks }] }` |
| PATCH | `/marks/:id` | Teacher/admin |
| DELETE | `/marks/:id` | Teacher/admin |
| GET | `/report-card/:studentId?examId=` | Report card payload |

Mark item adds `percentage` and `grade` computed by: `A+ >=90, A >=80, B+ >=70, B >=60, C >=50, D >=35, F <35`.

Report card payload:

```json
{
  "student": { "id": "uuid", "fullName": "Aarav Sharma", "admissionNo": "ICSE-2026-001", "className": "Class IX A" },
  "exam": { "id": "uuid", "name": "Half Yearly 2026" },
  "subjects": [{ "subject": "English", "marksObtained": 78, "maxMarks": 100, "percentage": 78, "grade": "B+" }],
  "totalObtained": 390,
  "totalMax": 500,
  "percentage": 78,
  "grade": "B+",
  "rank": 4,
  "classSize": 38,
  "classAverage": 76.4,
  "attendancePercentage": 94.2,
  "teacherRemarks": "Consistent performer."
}
```

## Attendance

| Method | Route | Notes |
|---|---|---|
| GET | `/attendance?studentId=&classId=&date=&from=&to=&month=&year=&page=&pageSize=` | Role-scoped |
| POST | `/attendance/bulk` | Teacher/admin: `{ date, classId, records: [{ studentId, status, remarks? }] }` where status is `present|absent|late|leave` |
| GET | `/attendance/summary?studentId=&classId=&month=&year=` | Monthly + annual percentages |

Summary payload:

```json
{
  "present": 120,
  "absent": 8,
  "late": 4,
  "leave": 2,
  "total": 134,
  "percentage": 89.55,
  "monthly": [{ "month": "2026-12", "percentage": 92.3, "present": 20, "total": 22 }],
  "annual": { "percentage": 90.1, "present": 220, "total": 244 }
}
```

## Transport

| Method | Route | Notes |
|---|---|---|
| GET | `/buses` | Bus list with `stops` and `allocations` |
| GET | `/buses/:id` | Detail |
| POST | `/buses` | Admin |
| PATCH | `/buses/:id` | Admin |
| DELETE | `/buses/:id` | Admin |
| POST | `/buses/:id/stops` | `{ stopName, sequence, pickupTime, dropTime }` |
| PATCH | `/bus-stops/:id` | Admin |
| DELETE | `/bus-stops/:id` | Admin |
| POST | `/buses/:id/allocations` | `{ studentId, pickupStopId, dropStopId, startDate, endDate? }` |
| DELETE | `/bus-allocations/:id` | Admin |

Bus fields: `busNo, driverName, driverPhone, capacity, routeName, startTime, returnTime, active`.

## Performance analysis

`GET /analytics/performance?classId=&examId=` returns:

```json
{
  "toppers": [{ "studentId": "uuid", "name": "Aarav Sharma", "percentage": 92.4, "grade": "A+" }],
  "needsImprovement": [{ "studentId": "uuid", "name": "Riya Verma", "percentage": 42.1, "grade": "D", "subject": "Mathematics" }],
  "subjectAverages": [{ "subject": "Mathematics", "average": 74.2, "passRate": 88 }],
  "classComparison": [{ "className": "IX A", "average": 78.4 }],
  "distribution": [{ "grade": "A+", "count": 4 }]
}
```

## Reports

`GET /reports/:type?format=pdf|xlsx&...` where `type` is one of `marks`, `attendance`, `homework`, `observations`, `performance`, `report-card`. Returns a binary file with `Content-Disposition: attachment`. `report-card` also accepts `studentId` and `examId`.

## Admin configuration

`GET|POST|PATCH|DELETE /classes`, `/subjects`, `/academic-years`: standard CRUD.
`GET /audit-logs?limit=&page=` returns admin audit events.

## Health

`GET /health` returns `{ status: 'ok', time: '...' }` without auth.
