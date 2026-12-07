<?php

declare(strict_types=1);

use App\Data\PricedLine;
use App\Data\QuotedLine;
use App\Data\QuotedSubOrder;
use App\Discounts\AppliedDiscount;
use App\Enums\DiscountScope;
use App\Services\VendorGrouper;

/**
 * A quoted line with already-applied discounts, as the engine would hand it over.
 *
 * @param  list<AppliedDiscount>  $discounts
 */
function grouperLine(int $productId, int $vendorId, string $vendorName, int $quantity, int $unitPrice, array $discounts = []): QuotedLine
{
    $priced = new PricedLine($productId, "Product {$productId}", 'misc', 'Misc', $vendorId, $vendorName, $quantity, $unitPrice);

    return new QuotedLine($priced, $discounts);
}

/**
 * The reference cart after the engine, plus a third vendor, listed with Vendor B (id 2) first.
 *
 * @return list<QuotedLine>
 */
function grouperCart(): array
{
    return [
        // Headphones, Vendor B: 20000 − 2000 − 900 = 17100.
        grouperLine(2, 2, 'Vendor B', 2, 10000, [
            new AppliedDiscount('category', 'Electronics −10%', DiscountScope::Line, 2000),
            new AppliedDiscount('loyalty', 'Loyal customer −5%', DiscountScope::Order, 900),
        ]),
        // USB-C cable, Vendor A: 12000 − 1200 − 540 = 10260.
        grouperLine(1, 1, 'Vendor A', 12, 1000, [
            new AppliedDiscount('category', 'Electronics −10%', DiscountScope::Line, 1200),
            new AppliedDiscount('loyalty', 'Loyal customer −5%', DiscountScope::Order, 540),
        ]),
        // Mouse, Vendor C: 2500, undiscounted.
        grouperLine(4, 3, 'Vendor C', 1, 2500),
        // Notebook, Vendor A: 1500 − 75 = 1425.
        grouperLine(3, 1, 'Vendor A', 3, 500, [
            new AppliedDiscount('loyalty', 'Loyal customer −5%', DiscountScope::Order, 75),
        ]),
    ];
}

/**
 * @param  list<QuotedSubOrder>  $groups
 * @return array<int, list<int>> vendor id => product ids, in group order
 */
function grouperProductIdsByVendor(array $groups): array
{
    $result = [];
    foreach ($groups as $group) {
        $result[$group->vendorId] = array_map(fn (QuotedLine $line): int => $line->line->productId, $group->lines);
    }

    return $result;
}

describe('VendorGrouper', function () {
    it('creates one sub-order per distinct vendor', function () {
        $groups = (new VendorGrouper)->group(grouperCart());

        expect($groups)->toHaveCount(3)
            ->toContainOnlyInstancesOf(QuotedSubOrder::class);
    });

    it('sorts the sub-orders by vendor id even when the cart lists a higher vendor first', function () {
        $groups = (new VendorGrouper)->group(grouperCart());

        expect(array_map(fn (QuotedSubOrder $g): int => $g->vendorId, $groups))->toBe([1, 2, 3])
            ->and(array_map(fn (QuotedSubOrder $g): string => $g->vendorName, $groups))->toBe(['Vendor A', 'Vendor B', 'Vendor C']);
    });

    it('puts exactly each vendor\'s own lines in its sub-order, keeping cart order', function () {
        $groups = (new VendorGrouper)->group(grouperCart());

        expect(grouperProductIdsByVendor($groups))->toBe([
            1 => [1, 3],
            2 => [2],
            3 => [4],
        ]);

        foreach ($groups as $group) {
            foreach ($group->lines as $line) {
                expect($line->line->vendorId)->toBe($group->vendorId);
            }
        }
    });

    it('carries every line into exactly one sub-order', function () {
        $cart = grouperCart();

        $groups = (new VendorGrouper)->group($cart);

        $lineCount = array_sum(array_map(fn (QuotedSubOrder $g): int => count($g->lines), $groups));
        expect($lineCount)->toBe(count($cart));
    });

    it('totals each sub-order from its own lines: Vendor A 11685, Vendor B 17100, Vendor C 2500', function () {
        [$vendorA, $vendorB, $vendorC] = (new VendorGrouper)->group(grouperCart());

        // Vendor A: 12000 + 1500 = 13500; 1740 + 75 = 1815 off.
        expect([$vendorA->subtotal, $vendorA->discountTotal, $vendorA->total])->toBe([13500, 1815, 11685])
            ->and([$vendorB->subtotal, $vendorB->discountTotal, $vendorB->total])->toBe([20000, 2900, 17100])
            ->and([$vendorC->subtotal, $vendorC->discountTotal, $vendorC->total])->toBe([2500, 0, 2500]);
    });

    it('keeps the sum of sub-order totals equal to the sum of line totals', function () {
        $cart = grouperCart();

        $groups = (new VendorGrouper)->group($cart);

        $lineTotals = array_sum(array_map(fn (QuotedLine $l): int => $l->total, $cart));
        $groupTotals = array_sum(array_map(fn (QuotedSubOrder $g): int => $g->total, $groups));

        expect($lineTotals)->toBe(31285)
            ->and($groupTotals)->toBe(31285);
    });

    it('puts a single-vendor cart in a single sub-order', function () {
        $groups = (new VendorGrouper)->group([
            grouperLine(1, 5, 'Vendor E', 1, 100),
            grouperLine(2, 5, 'Vendor E', 2, 100),
        ]);

        expect($groups)->toHaveCount(1)
            ->and($groups[0]->vendorId)->toBe(5)
            ->and($groups[0]->total)->toBe(300);
    });

    it('returns no sub-orders for no lines', function () {
        expect((new VendorGrouper)->group([]))->toBe([]);
    });
});

describe('QuotedSubOrder::fromLines', function () {
    it('sums subtotal, discount total and total from the given lines', function () {
        $sub = QuotedSubOrder::fromLines(1, 'Vendor A', [
            grouperLine(1, 1, 'Vendor A', 12, 1000, [
                new AppliedDiscount('category', 'Electronics −10%', DiscountScope::Line, 1200),
                new AppliedDiscount('loyalty', 'Loyal customer −5%', DiscountScope::Order, 540),
            ]),
            grouperLine(3, 1, 'Vendor A', 3, 500, [
                new AppliedDiscount('loyalty', 'Loyal customer −5%', DiscountScope::Order, 75),
            ]),
        ]);

        expect($sub->vendorId)->toBe(1)
            ->and($sub->vendorName)->toBe('Vendor A')
            ->and($sub->lines)->toHaveCount(2)
            ->and([$sub->subtotal, $sub->discountTotal, $sub->total])->toBe([13500, 1815, 11685]);
    });
});

describe('QuotedLine', function () {
    it('derives its discount total and total from its subtotal and discounts', function () {
        $line = grouperLine(1, 1, 'Vendor A', 12, 1000, [
            new AppliedDiscount('category', 'Electronics −10%', DiscountScope::Line, 1200),
            new AppliedDiscount('loyalty', 'Loyal customer −5%', DiscountScope::Order, 540),
        ]);

        expect($line->line->subtotal)->toBe(12000)
            ->and($line->discountTotal)->toBe(1740)
            ->and($line->total)->toBe(10260);
    });
});
