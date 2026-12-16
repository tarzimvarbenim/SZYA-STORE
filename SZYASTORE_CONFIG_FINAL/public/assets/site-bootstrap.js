
(function(){
  if(/^\/(?:urun|product)\/\d+\/?$/i.test(window.location.pathname)){
    document.documentElement.classList.add('szy-product-route');
  }
})();
