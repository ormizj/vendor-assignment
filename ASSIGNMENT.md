# Laravel + React Task: Multi-Vendor Order Processing with Dynamic Pricing Engine

## Task Description

You are tasked with developing a feature within an e-commerce system that supports multiple vendors.

Each product can be listed by different vendors at different prices.

When a customer places an order containing multiple products from multiple vendors, the system must:

1. Calculate the best price per product (lowest) from available vendors.
2. Group products by vendor and create sub-orders for each vendor.
3. Dispatch a queued job for each sub-order to notify the vendor (simulate notification via log).
4. **Bonus** — Apply a dynamic discount rule engine based on:
   - Quantity-based thresholds.
   - Product category.

## Backend — Laravel

The application should:

1. Accept a cart input.
2. Identify the lowest price for each product.
3. Apply discount rules dynamically.
4. Create one main order and multiple sub-orders grouped by vendor.
5. Dispatch `NotifyVendorJob` for each vendor sub-order.
6. Log the simulated vendor notification to `storage/logs/laravel.log`.
7. Bind the discount rules and resolve them dynamically.

## Frontend

Create a simple frontend application using React

The frontend should provide a basic flow to:

1. Display available products.
2. Add products to a cart and manage quantities.
3. Display the selected vendor/price and applicable discounts.
4. Review the order before submitting.
5. Submit the order through the Laravel API.
6. Display the created order and its vendor sub-orders.

The frontend does not need to be production-level. Focus on clean structure, API integration, usability, and handling basic loading/error states.

## Bonus

### Backend

Add unit/feature tests to validate:

- Proper vendor grouping.
- Lowest-price selection.
- Discount application.
- Job dispatching.

### Discount Rules

Implement a `DiscountRuleInterface` with at least:

- `CategoryDiscountRule`
- `LoyaltyCustomerDiscountRule`

The rules should be resolved dynamically so additional discount rules can be added without significantly changing the main order-processing logic.

## Technical Expectations

Use standard Laravel and frontend best practices.