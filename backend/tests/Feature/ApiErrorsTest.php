<?php

declare(strict_types=1);

use function Pest\Laravel\get;

it('answers an unknown api route with a json 404', function () {
    get('/api/does-not-exist')
        ->assertNotFound()
        ->assertHeader('Content-Type', 'application/json')
        ->assertJsonStructure(['message']);
});
