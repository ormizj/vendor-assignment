<?php

it('reports the application as healthy', function () {
    $this->get('/up')->assertOk();
});
