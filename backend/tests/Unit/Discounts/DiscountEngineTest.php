<?php

declare(strict_types=1);

use App\Data\PricedLine;
use App\Data\QuotedLine;
use App\Discounts\AppliedDiscount;
use App\Discounts\DiscountContext;
use App\Discounts\DiscountEngine;
use App\Discounts\DiscountRuleInterface;
use App\Discounts\Rules\CategoryDiscountRule;
use App\Discounts\Rules\QuantityThresholdDiscountRule;
use App\Enums\DiscountScope;
use App\Models\Customer;
use App\Support\Money;
use Illuminate\Container\RewindableGenerator;

/*
| The engine is built by hand from stub rules and the real line rules, with no app or container.
| The policy under test (30-discount-engine.md, ASSESSMENTS.md D-06, D-19, D-22, D-24, D-25):
|   stage 1: per line, each line discount is capped at the line, then the largest wins; equal amounts go to
|            the earlier rule; a 0-cent discount is never recorded (D-24, D-25).
|   stage 2: on the post-stage-1 subtotal, the largest order discount wins (same cap and tie-break);
|            allocate by largest remainder weighted by post-stage-1 line values; zero shares unrecorded.
*/

function engineLine(int $productId, int $quantity, int $unitPrice, string $slug = 'misc', string $categoryName = 'Misc', int $vendorId = 1): PricedLine
{
    return new PricedLine($productId, "Product {$productId}", $slug, $categoryName, $vendorId, "Vendor {$vendorId}", $quantity, $unitPrice);
}

/**
 * A stub rule whose amount is decided by a closure; the closure returning null means "doesn't apply".
 *
 * @param  Closure(DiscountContext): ?int  $amount
 */
function engineStubRule(string $key, DiscountScope $scope, Closure $amount, ?string $label = null): DiscountRuleInterface
{
    return new class($key, $scope, $amount, $label ?? "{$key} label") implements DiscountRuleInterface
    {
        /** @param  Closure(DiscountContext): ?int  $amount */
        public function __construct(
            private readonly string $key,
            private readonly DiscountScope $scope,
            private readonly Closure $amount,
            private readonly string $label,
        ) {}

        public function key(): string
        {
            return $this->key;
        }

        public function scope(): DiscountScope
        {
            return $this->scope;
        }

        public function apply(DiscountContext $context): ?AppliedDiscount
        {
            $amount = ($this->amount)($context);

            return $amount === null ? null : new AppliedDiscount($this->key, $this->label, $this->scope, $amount);
        }
    };
}

function engineFixedRule(string $key, DiscountScope $scope, ?int $amount): DiscountRuleInterface
{
    return engineStubRule($key, $scope, fn (DiscountContext $context): ?int => $amount);
}

/** A loyalty stand-in that reads no customer state: 5% of whatever base it is given. */
function engineLoyaltyStub(): DiscountRuleInterface
{
    return engineStubRule('loyalty', DiscountScope::Order, fn (DiscountContext $context): int => Money::percentOf($context->base, 500), 'Loyal customer −5%');
}

/** @return list<PricedLine> the reference cart from 30-discount-engine.md */
function engineReferenceCart(): array
{
    return [
        engineLine(1, 12, 1000, 'electronics', 'Electronics', 1),   // USB-C cable, Vendor A, 12000
        engineLine(2, 2, 10000, 'electronics', 'Electronics', 2),   // Headphones,  Vendor B, 20000
        engineLine(3, 3, 500, 'stationery', 'Stationery', 1),       // Notebook,    Vendor A, 1500
    ];
}

/** @return list<DiscountRuleInterface> the reference config: quantity 10+ 5%, electronics 10%, loyalty 5% */
function engineReferenceRules(): array
{
    return [
        new QuantityThresholdDiscountRule([10 => 500]),
        new CategoryDiscountRule(['electronics' => 1000]),
        engineLoyaltyStub(),
    ];
}

/**
 * @param  list<QuotedLine>  $quoted
 * @return list<int>
 */
function engineTotals(array $quoted): array
{
    return array_map(fn (QuotedLine $line): int => $line->total, $quoted);
}

/**
 * @param  list<QuotedLine>  $quoted
 * @return list<int>
 */
function engineOrderShares(array $quoted): array
{
    return array_map(
        fn (QuotedLine $line): int => array_sum(array_map(
            fn (AppliedDiscount $discount): int => $discount->scope === DiscountScope::Order ? $discount->amount : 0,
            $line->discounts,
        )),
        $quoted,
    );
}

describe('the reference cart', function () {
    it('produces the documented per-line discounts and totals 10260, 17100 and 1425', function () {
        $quoted = (new DiscountEngine(engineReferenceRules()))->apply(engineReferenceCart(), new Customer);

        expect($quoted)->toHaveCount(3);

        expect($quoted[0]->discounts)->toEqual([
            new AppliedDiscount('category', 'Electronics −10%', DiscountScope::Line, 1200),
            new AppliedDiscount('loyalty', 'Loyal customer −5%', DiscountScope::Order, 540),
        ])->and($quoted[0]->discountTotal)->toBe(1740)
            ->and($quoted[0]->total)->toBe(10260);

        expect($quoted[1]->discounts)->toEqual([
            new AppliedDiscount('category', 'Electronics −10%', DiscountScope::Line, 2000),
            new AppliedDiscount('loyalty', 'Loyal customer −5%', DiscountScope::Order, 900),
        ])->and($quoted[1]->discountTotal)->toBe(2900)
            ->and($quoted[1]->total)->toBe(17100);

        expect($quoted[2]->discounts)->toEqual([
            new AppliedDiscount('loyalty', 'Loyal customer −5%', DiscountScope::Order, 75),
        ])->and($quoted[2]->discountTotal)->toBe(75)
            ->and($quoted[2]->total)->toBe(1425);
    });

    it('adds up to an order total of 28785, with Vendor A at 11685 and Vendor B at 17100', function () {
        $quoted = (new DiscountEngine(engineReferenceRules()))->apply(engineReferenceCart(), new Customer);

        $vendorTotal = fn (int $vendorId): int => array_sum(array_map(
            fn (QuotedLine $line): int => $line->line->vendorId === $vendorId ? $line->total : 0,
            $quoted,
        ));

        expect(array_sum(engineTotals($quoted)))->toBe(28785)
            ->and(array_sum(engineOrderShares($quoted)))->toBe(1515)
            ->and($vendorTotal(1))->toBe(11685)
            ->and($vendorTotal(2))->toBe(17100);
    });

    it('works with the lazy rewindable iterable that the container\'s tagged() returns', function () {
        $rules = engineReferenceRules();
        $lazyRules = new RewindableGenerator(function () use ($rules) {
            yield from $rules;
        }, count($rules));

        $quoted = (new DiscountEngine($lazyRules))->apply(engineReferenceCart(), new Customer);

        expect(engineTotals($quoted))->toBe([10260, 17100, 1425]);
    });
});

describe('stage 1: line rules', function () {
    it('applies only the largest line discount: category 1200 beats quantity 600 on 12 × 1000 electronics', function (bool $categoryFirst) {
        $quantity = new QuantityThresholdDiscountRule([10 => 500]);
        $category = new CategoryDiscountRule(['electronics' => 1000]);
        $rules = $categoryFirst ? [$category, $quantity] : [$quantity, $category];

        $quoted = (new DiscountEngine($rules))->apply([engineLine(1, 12, 1000, 'electronics', 'Electronics')], new Customer);

        expect($quoted[0]->discounts)->toEqual([
            new AppliedDiscount('category', 'Electronics −10%', DiscountScope::Line, 1200),
        ])->and($quoted[0]->discountTotal)->toBe(1200)
            ->and($quoted[0]->total)->toBe(10800);
    })->with([
        'quantity rule listed first' => [false],
        'category rule listed first' => [true],
    ]);

    it('applies the quantity discount on a line the category rule does not cover: 250 on 10 × 500 stationery', function () {
        $rules = [
            new QuantityThresholdDiscountRule([10 => 500]),
            new CategoryDiscountRule(['electronics' => 1000]),
        ];

        // 5% of 5000 = 250; the category map has no 'stationery', so the quantity rule is the only candidate.
        $quoted = (new DiscountEngine($rules))->apply([engineLine(1, 10, 500, 'stationery', 'Stationery')], new Customer);

        expect($quoted[0]->discounts)->toEqual([
            new AppliedDiscount('quantity', '10+ units −5%', DiscountScope::Line, 250),
        ])->and($quoted[0]->discountTotal)->toBe(250)
            ->and($quoted[0]->total)->toBe(4750);
    });

    it('applies only the largest line discount: quantity 1800 beats category 1200 on 12 × 1000 electronics', function (bool $categoryFirst) {
        $quantity = new QuantityThresholdDiscountRule([10 => 1500]);
        $category = new CategoryDiscountRule(['electronics' => 1000]);
        $rules = $categoryFirst ? [$category, $quantity] : [$quantity, $category];

        // 15% of 12000 = 1800 against 10% of 12000 = 1200: the larger amount wins whatever the config order.
        $quoted = (new DiscountEngine($rules))->apply([engineLine(1, 12, 1000, 'electronics', 'Electronics')], new Customer);

        expect($quoted[0]->discounts)->toEqual([
            new AppliedDiscount('quantity', '10+ units −15%', DiscountScope::Line, 1800),
        ])->and($quoted[0]->discountTotal)->toBe(1800)
            ->and($quoted[0]->total)->toBe(10200);
    })->with([
        'quantity rule listed first' => [false],
        'category rule listed first' => [true],
    ]);

    it('gives an equal line discount to the rule listed earlier', function (string $first, string $second) {
        $rules = [
            engineFixedRule($first, DiscountScope::Line, 100),
            engineFixedRule($second, DiscountScope::Line, 100),
        ];

        $quoted = (new DiscountEngine($rules))->apply([engineLine(1, 1, 1000)], new Customer);

        expect($quoted[0]->discounts)->toHaveCount(1)
            ->and($quoted[0]->discounts[0]->ruleKey)->toBe($first)
            ->and($quoted[0]->total)->toBe(900);
    })->with([
        'alpha first' => ['alpha', 'beta'],
        'beta first' => ['beta', 'alpha'],
    ]);

    it('never stacks two line discounts on the same line', function () {
        $rules = [
            engineFixedRule('small', DiscountScope::Line, 100),
            engineFixedRule('large', DiscountScope::Line, 300),
            engineFixedRule('medium', DiscountScope::Line, 200),
        ];

        $quoted = (new DiscountEngine($rules))->apply([engineLine(1, 1, 1000)], new Customer);

        expect($quoted[0]->discounts)->toEqual([
            new AppliedDiscount('large', 'large label', DiscountScope::Line, 300),
        ])->and($quoted[0]->total)->toBe(700);
    });

    it('leaves a line undiscounted when no line rule applies', function () {
        $rules = [engineFixedRule('never', DiscountScope::Line, null)];

        $quoted = (new DiscountEngine($rules))->apply([engineLine(1, 3, 500)], new Customer);

        expect($quoted[0]->discounts)->toBe([])
            ->and($quoted[0]->discountTotal)->toBe(0)
            ->and($quoted[0]->total)->toBe(1500);
    });

    it('evaluates line rules on each line with that line\'s subtotal as the base', function () {
        /** @var list<DiscountContext> $seen */
        $seen = [];
        $customer = new Customer;
        $spy = engineStubRule('spy', DiscountScope::Line, function (DiscountContext $context) use (&$seen): ?int {
            $seen[] = $context;

            return null;
        });

        (new DiscountEngine([$spy]))->apply(engineReferenceCart(), $customer);

        expect($seen)->toHaveCount(3)
            ->and(array_map(fn (DiscountContext $c): int => $c->base, $seen))->toBe([12000, 20000, 1500])
            ->and(array_map(fn (DiscountContext $c): ?int => $c->line?->productId, $seen))->toBe([1, 2, 3])
            ->and($seen[0]->customer)->toBe($customer);
    });

    it('clamps a line discount to the line subtotal so the line never goes below zero', function () {
        $rules = [engineFixedRule('greedy', DiscountScope::Line, 5000)];

        $quoted = (new DiscountEngine($rules))->apply([engineLine(1, 1, 1000)], new Customer);

        expect($quoted[0]->discounts)->toEqual([
            new AppliedDiscount('greedy', 'greedy label', DiscountScope::Line, 1000),
        ])->and($quoted[0]->discountTotal)->toBe(1000)
            ->and($quoted[0]->total)->toBe(0);
    });

    it('compares line discounts after capping them, so an equal capped amount goes to the earlier rule', function () {
        // On a 1000-cent line both rules cap to 1000: a tie in what the customer saves (D-25).
        $rules = [
            engineFixedRule('first', DiscountScope::Line, 1200),
            engineFixedRule('second', DiscountScope::Line, 1500),
        ];

        $quoted = (new DiscountEngine($rules))->apply([engineLine(1, 1, 1000)], new Customer);

        expect($quoted[0]->discounts)->toEqual([
            new AppliedDiscount('first', 'first label', DiscountScope::Line, 1000),
        ]);
    });

    it('does not record a line discount that rounds to zero cents', function () {
        // 5% of a 9-cent line is 0.45 cents, which rounds to 0 (D-24): the line shows no discount.
        $rules = [new CategoryDiscountRule(['electronics' => 500])];

        $quoted = (new DiscountEngine($rules))->apply([engineLine(1, 1, 9, 'electronics', 'Electronics')], new Customer);

        expect($quoted[0]->discounts)->toBe([])
            ->and($quoted[0]->total)->toBe(9);
    });

    it('lets a later rule with a real discount win over an earlier rule that rounds to zero', function () {
        $rules = [
            engineFixedRule('rounds-to-zero', DiscountScope::Line, 0),
            engineFixedRule('real', DiscountScope::Line, 1),
        ];

        $quoted = (new DiscountEngine($rules))->apply([engineLine(1, 1, 9)], new Customer);

        expect($quoted[0]->discounts)->toEqual([
            new AppliedDiscount('real', 'real label', DiscountScope::Line, 1),
        ]);
    });
});

describe('stage 2: order rules', function () {
    it('evaluates each order rule once, on the subtotal after line discounts, with no line', function () {
        /** @var list<DiscountContext> $seen */
        $seen = [];
        $customer = new Customer;
        $spy = engineStubRule('spy', DiscountScope::Order, function (DiscountContext $context) use (&$seen): ?int {
            $seen[] = $context;

            return null;
        });
        $rules = [new QuantityThresholdDiscountRule([10 => 500]), new CategoryDiscountRule(['electronics' => 1000]), $spy];

        (new DiscountEngine($rules))->apply(engineReferenceCart(), $customer);

        // 10800 + 18000 + 1500 after stage 1.
        expect($seen)->toHaveCount(1)
            ->and($seen[0]->base)->toBe(30300)
            ->and($seen[0]->line)->toBeNull()
            ->and($seen[0]->customer)->toBe($customer);
    });

    it('applies only the largest order discount: loyalty 1515 beats a 2% rule worth 606', function (bool $loyaltyFirst) {
        $weekend = engineStubRule('weekend', DiscountScope::Order, fn (DiscountContext $c): int => Money::percentOf($c->base, 200));
        $loyalty = engineLoyaltyStub();
        $lineRules = [new QuantityThresholdDiscountRule([10 => 500]), new CategoryDiscountRule(['electronics' => 1000])];
        $rules = [...$lineRules, ...($loyaltyFirst ? [$loyalty, $weekend] : [$weekend, $loyalty])];

        $quoted = (new DiscountEngine($rules))->apply(engineReferenceCart(), new Customer);

        $orderKeys = [];
        foreach ($quoted as $line) {
            foreach ($line->discounts as $discount) {
                if ($discount->scope === DiscountScope::Order) {
                    $orderKeys[] = $discount->ruleKey;
                }
            }
        }

        expect(array_unique($orderKeys))->toBe(['loyalty'])
            ->and(engineOrderShares($quoted))->toBe([540, 900, 75])
            ->and(engineTotals($quoted))->toBe([10260, 17100, 1425]);
    })->with([
        'weekend rule listed first' => [false],
        'loyalty rule listed first' => [true],
    ]);

    it('gives an equal order discount to the rule listed earlier', function (string $first, string $second) {
        $rules = [
            engineFixedRule($first, DiscountScope::Order, 100),
            engineFixedRule($second, DiscountScope::Order, 100),
        ];

        $quoted = (new DiscountEngine($rules))->apply([engineLine(1, 1, 1000)], new Customer);

        expect($quoted[0]->discounts)->toEqual([
            new AppliedDiscount($first, "{$first} label", DiscountScope::Order, 100),
        ]);
    })->with([
        'alpha first' => ['alpha', 'beta'],
        'beta first' => ['beta', 'alpha'],
    ]);

    it('records the order discount on each line with the winning rule\'s key and label and the order scope', function () {
        $rules = [engineStubRule('promo', DiscountScope::Order, fn (DiscountContext $c): int => 300, 'Spring promo')];

        $quoted = (new DiscountEngine($rules))->apply([engineLine(1, 1, 1000), engineLine(2, 2, 1000)], new Customer);

        // allocate(300, [1000, 2000]) = [100, 200].
        expect($quoted[0]->discounts)->toEqual([new AppliedDiscount('promo', 'Spring promo', DiscountScope::Order, 100)])
            ->and($quoted[1]->discounts)->toEqual([new AppliedDiscount('promo', 'Spring promo', DiscountScope::Order, 200)]);
    });

    it('splits the order discount exactly, giving the rounding leftover to the first of equal lines', function () {
        $rules = [engineFixedRule('order', DiscountScope::Order, 10)];
        $lines = [engineLine(1, 1, 100), engineLine(2, 1, 100), engineLine(3, 1, 100)];

        $quoted = (new DiscountEngine($rules))->apply($lines, new Customer);

        expect(engineOrderShares($quoted))->toBe([4, 3, 3])
            ->and(array_sum(engineOrderShares($quoted)))->toBe(10)
            ->and(engineTotals($quoted))->toBe([96, 97, 97]);
    });

    it('weights the split by each line\'s value after line discounts, not by its subtotal', function () {
        $halfOffFirstLine = engineStubRule('half', DiscountScope::Line, fn (DiscountContext $c): ?int => $c->line?->productId === 1 ? 500 : null);
        $rules = [$halfOffFirstLine, engineFixedRule('order', DiscountScope::Order, 100)];

        // Subtotals 1000 and 500; after stage 1 both are 500, so the 100 splits 50 / 50 (not 67 / 33).
        $quoted = (new DiscountEngine($rules))->apply([engineLine(1, 1, 1000), engineLine(2, 1, 500)], new Customer);

        expect(engineOrderShares($quoted))->toBe([50, 50])
            ->and(engineTotals($quoted))->toBe([450, 450]);
    });

    it('does not record a zero-cent order share on a line', function () {
        $rules = [engineFixedRule('order', DiscountScope::Order, 1)];

        // allocate(1, [1, 999]) = [0, 1].
        $quoted = (new DiscountEngine($rules))->apply([engineLine(1, 1, 1), engineLine(2, 1, 999)], new Customer);

        expect($quoted[0]->discounts)->toBe([])
            ->and($quoted[0]->total)->toBe(1)
            ->and($quoted[1]->discounts)->toEqual([new AppliedDiscount('order', 'order label', DiscountScope::Order, 1)])
            ->and($quoted[1]->total)->toBe(998);
    });

    it('gives no order share to a line that line discounts already brought to zero', function () {
        $freeFirstLine = engineStubRule('free', DiscountScope::Line, fn (DiscountContext $c): ?int => $c->line?->productId === 1 ? 1000 : null);
        $rules = [$freeFirstLine, engineFixedRule('order', DiscountScope::Order, 100)];

        $quoted = (new DiscountEngine($rules))->apply([engineLine(1, 1, 1000), engineLine(2, 1, 1000)], new Customer);

        expect($quoted[0]->discounts)->toEqual([new AppliedDiscount('free', 'free label', DiscountScope::Line, 1000)])
            ->and($quoted[0]->total)->toBe(0)
            ->and(engineOrderShares($quoted))->toBe([0, 100])
            ->and($quoted[1]->total)->toBe(900);
    });

    it('clamps the order discount to the subtotal after line discounts so no line goes below zero', function () {
        $rules = [engineFixedRule('greedy', DiscountScope::Order, 99999)];

        $quoted = (new DiscountEngine($rules))->apply([engineLine(1, 12, 100), engineLine(2, 3, 100)], new Customer);

        expect(engineOrderShares($quoted))->toBe([1200, 300])
            ->and(engineTotals($quoted))->toBe([0, 0]);
    });

    it('applies no order discount when no order rule applies', function () {
        $rules = [engineFixedRule('never', DiscountScope::Order, null)];

        $quoted = (new DiscountEngine($rules))->apply(engineReferenceCart(), new Customer);

        expect(engineOrderShares($quoted))->toBe([0, 0, 0])
            ->and(engineTotals($quoted))->toBe([12000, 20000, 1500]);
    });
});

describe('the result', function () {
    it('returns one quoted line per priced line, in the input order', function () {
        $lines = [engineLine(3, 1, 300), engineLine(1, 1, 100), engineLine(2, 1, 200)];

        $quoted = (new DiscountEngine([]))->apply($lines, new Customer);

        expect($quoted)->toHaveCount(3)
            ->and(array_map(fn (QuotedLine $q): int => $q->line->productId, $quoted))->toBe([3, 1, 2])
            ->and(engineTotals($quoted))->toBe([300, 100, 200]);
    });

    it('never produces a negative line total', function () {
        $rules = [
            engineFixedRule('greedy-line', DiscountScope::Line, PHP_INT_MAX),
            engineFixedRule('greedy-order', DiscountScope::Order, PHP_INT_MAX),
        ];

        $quoted = (new DiscountEngine($rules))->apply(engineReferenceCart(), new Customer);

        expect(engineTotals($quoted))->each->toBe(0);
    });
});
