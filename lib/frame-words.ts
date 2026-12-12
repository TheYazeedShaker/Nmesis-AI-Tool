// What "Use this view" says when it can't take the configurator's frame (client and server alike).
// Plain words, and nothing else is offered: no screenshot, no tab capture, no upload instead.
export const NOT_CONNECTED='This configurator isn’t connected to the Studio yet.';
// The interior, when the configurator doesn't yet say where the person looks in its panorama (docs/configurator-interior-bridge.md).
export const INTERIOR_NOT_YET='The interior view isn’t connected to the Studio yet, so take the view from the outside of the car.';
// Taking a frame again from its reference, when its file is gone (it expires): what a person reads
// when the car, or its colour or trim, isn't there any more.
export const CAR_GONE='This car is no longer in your Studio, so its view can’t be taken again. Choose a car and use its view.';
export const FINISH_GONE='The configurator no longer has this colour or trim, so this view can’t be taken again. Choose the view again in the configurator.';
