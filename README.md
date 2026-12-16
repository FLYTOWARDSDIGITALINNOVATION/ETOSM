# EToSM Technology — E-Commerce & Billing Platform

Full-stack e-commerce storefront, inventory, GST invoicing, and order/shipping management platform built for **EToSM Technology**.

---

## Tech Stack

- **Frontend:** React 19, Vite, React Router, Axios, jsPDF (vector PDF invoices & shipping labels), Chart.js, Framer Motion, Lucide React, React Icons
- **Backend:** Node.js, Express 5, MongoDB (Mongoose), JWT Authentication, Google OAuth, Razorpay, Nodemailer, Multer

---

## Project Structure

```text
ETOSM/
├── backend/
│   ├── server.js          # Express API, MongoDB schemas/models, auth, billing, orders & admin routes
│   ├── package.json       # Backend dependencies & start script
│   └── .env               # Environment variables (MongoDB URI, JWT secret, Razorpay, SMTP, etc.)
├── frontend/
│   ├── src/
│   │   ├── admin/         # Admin Dashboard, Products, Offline Products, Invoices, Quotations, Credit Notes, Shipping Labels
│   │   ├── pages/         # Storefront pages (Home, Category, Product Detail, Cart, Checkout, Orders, etc.)
│   │   ├── components/    # Reusable UI components
│   │   └── utils/         # PDF generators (invoicePdfGenerator.js, etc.) & helpers
│   └── package.json       # Frontend dependencies & Vite scripts
└── README.md
```

---

## Key Features

### Storefront
- Product catalog by category, search, product detail pages, reviews, wishlist, and cart
- Checkout with Razorpay payment integration and Google OAuth / email-password login
- Order tracking and customer support

### Admin Panel (`/admin` / `/admintest`)
- **Dashboard:** Overview of Total Products, Offline Products, Total Orders, Active Discounts, Categories, and Recent Orders
- **Products & Categories:** Add, edit, remove, and manage online products, categories, bestsellers, and stock
- **Offline Products:** Manage offline/store-only products with SKU, HSN/SAC code, GST %, and pricing
- **Invoices & Billing:**
  - Create GST Tax Invoices (online + offline products, CGST/SGST/IGST, HSN summary)
  - Paid Invoices, Pending Invoices, Quotations, Credit Notes, and Billing Reports
  - Vector PDF generation & printing (`jsPDF`)
- **Orders & Shipping:**
  - Orders management and status updates
  - Thermal Shipping Labels generator & PDF export from online orders and invoices
- **Customer Management:** Manage registered and custom billing customers

---

## How to Run Locally

### Prerequisites
- **Node.js** (v18+ recommended)
- **MongoDB** (local MongoDB instance or MongoDB Atlas URI)

### 1. Start the Backend
```bash
cd backend
npm install
```
Create a `.env` file inside `backend/` with your configuration (e.g. `MONGO_URI`, `JWT_SECRET`, `PORT`, Razorpay/email keys as needed), then run:
```bash
npm start
```
This runs `node server.js`.

### 2. Start the Frontend
Open a new terminal:
```bash
cd frontend
npm install
npm start
```
This starts the Vite dev server (typically at `http://localhost:3000`).

### 3. Build Frontend for Production
```bash
cd frontend
npm run build
```
